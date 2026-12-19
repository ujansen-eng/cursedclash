
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { randomBytes } from 'crypto';

const app = express();
const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: true,
    methods: ['GET', 'POST']
  }
});

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 10;
const ARENA_RADIUS = 54;

const rooms = new Map();
const players = new Map();
const validFighters = new Set(['void-mage', 'brawler', 'gambler']);
const matchLoops = new Map();

const fighterStats = {
  'void-mage': { hp: 900, move: 6.5, basic: 35, color: 0x1679bd },
  brawler: { hp: 1100, move: 7.5, basic: 45, color: 0xe87b2d },
  gambler: { hp: 1000, move: 6.8, basic: 40, color: 0x2abe72 }
};

const BLACK_FLASH_CHAIN_DAMAGE = [60, 85, 115, 200];
const BLACK_FLASH_FRONT_DAMAGE = 130;
const BLACK_FLASH_CHAIN_DELAY = 240;
const BLACK_FLASH_CHAIN_WINDOW = 850;
const BLACK_FLASH_SKILL_COOLDOWN = 7;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function stopMatch(room) {
  if (room.matchInterval) {
    clearInterval(room.matchInterval);
    room.matchInterval = null;
  }
  matchLoops.delete(room.id);
  if (room.match) room.match.started = false;
}

function makeMatchPlayer(id, member, x, z, angle) {
  const fighter = cleanFighter(member.fighter);
  const stats = fighterStats[fighter];
  return {
    id,
    uid: member.uid,
    name: member.name,
    fighter,
    x,
    z,
    spawnX: x,
    spawnZ: z,
    hp: stats.hp,
    maxHp: stats.hp,
    move: stats.move,
    basic: stats.basic,
    dead: false,
    angle,
    skillCooldown: [0, 0, 0, 0],
    blackFlashChain: 0,
    blackFlashUntil: 0,
    blackFlashReadyAt: 0,
    blackFlashQueued: false,
    blackFlashVariantUntil: 0,
    blackFlashVariantReadyAt: 0,
    overdriveQueued: false,
    stun: 0,
    blocking: false,
    evasiveCharges: 0,
    evasiveTimer: 0,
    evasiveDirection: { x: 0, z: 0 },
    dashTimer: 0,
    dashCooldown: 0,
    dashHit: false,
    dashWasDown: false,
    dashBack: false,
    dashDirection: { x: 0, z: 1 },
    ultimateMeter: 0,
    ultimateUntil: 0,
    ultimateType: null,
    ultimateTick: 0,
    jackpotUntil: 0,
    invulnerableUntil: Date.now() + 1200,
    isDummy: false,
    input: {
      x: 0, z: 0, attack: false, skill: null, respawn: false, facing: null,
      dash: false, dashBack: false, evasive: 0, ultimate: false, block: false
    }
  };
}

function makeTrainingDummy(roomId) {
  const id = `training-dummy:${roomId}`;
  return {
    id,
    uid: null,
    name: 'Training Dummy',
    fighter: 'training-dummy',
    x: 0,
    z: 0,
    spawnX: 0,
    spawnZ: 0,
    hp: 1000,
    maxHp: 1000,
    move: 0,
    basic: 0,
    dead: false,
    angle: 0,
    skillCooldown: [0, 0, 0, 0],
    stun: 0,
    blocking: false,
    evasiveCharges: 0,
    evasiveTimer: 0,
    evasiveDirection: { x: 0, z: 0 },
    dashTimer: 0,
    dashCooldown: 0,
    dashHit: false,
    dashWasDown: false,
    dashBack: false,
    dashDirection: { x: 0, z: 1 },
    ultimateMeter: 0,
    ultimateUntil: 0,
    ultimateType: null,
    ultimateTick: 0,
    jackpotUntil: 0,
    invulnerableUntil: 0,
    respawnAt: 0,
    isDummy: true,
    input: {
      x: 0, z: 0, attack: false, skill: null, respawn: false, facing: null,
      dash: false, dashBack: false, evasive: 0, ultimate: false, block: false
    }
  };
}

function serializeMatchPlayer(player) {
  return {
    id: player.id,
    name: player.name,
    fighter: player.fighter,
    isDummy: player.isDummy,
    x: Number(player.x.toFixed(3)),
    z: Number(player.z.toFixed(3)),
    hp: player.hp,
    maxHp: player.maxHp,
    dead: player.dead,
    stun: player.stun,
    blocking: player.blocking,
    evasiveCharges: player.evasiveCharges,
    ultimateMeter: player.ultimateMeter,
    ultimateType: player.ultimateType,
    ultimateUntil: player.ultimateUntil,
    jackpotUntil: player.jackpotUntil,
    angle: Number(player.angle.toFixed(3)),
    blackFlashChain: player.blackFlashChain || 0,
    blackFlashVariantOpen: player.blackFlashVariantUntil > Date.now(),
    blackFlashVariantReadyIn: player.blackFlashVariantUntil > Date.now()
      ? Math.max(0, Number(((player.blackFlashVariantReadyAt - Date.now()) / 1000).toFixed(2)))
      : 0,
    skillCooldown: player.skillCooldown.map(value => Number(value.toFixed(2)))
  };
}

function matchStartPayload(room) {
  return {
    roomId: room.id,
    roomCode: room.isPrivate ? room.code : null,
    players: [...room.match.players.values()].map(serializeMatchPlayer)
  };
}

function emitMatchState(room) {
  if (!room.match?.started) return;
  io.to(room.id).emit('match:state', {
    players: [...room.match.players.values()].map(serializeMatchPlayer)
  });
}

function emitCombatFx(room, effect) {
  if (room.match?.started) io.to(room.id).emit('match:fx', effect);
}

function respawnPlayer(player, now) {
  player.dead = false;
  player.hp = player.maxHp;
  player.x = player.spawnX;
  player.z = player.spawnZ;
  player.angle = Math.atan2(-player.x, -player.z);
  player.skillCooldown = [0, 0, 0, 0];
  player.blackFlashChain = 0;
  player.blackFlashUntil = 0;
  player.blackFlashReadyAt = 0;
  player.blackFlashQueued = false;
  player.blackFlashVariantUntil = 0;
  player.blackFlashVariantReadyAt = 0;
  player.overdriveQueued = false;
  player.stun = 0;
  player.blocking = false;
  player.evasiveCharges = 0;
  player.evasiveTimer = 0;
  player.dashTimer = 0;
  player.dashCooldown = 0;
  player.dashHit = false;
  player.dashWasDown = false;
  player.dashBack = false;
  player.ultimateMeter = 0;
  player.ultimateUntil = 0;
  player.ultimateType = null;
  player.ultimateTick = 0;
  player.jackpotUntil = 0;
  player.invulnerableUntil = now + 1200;
  player.respawnAt = 0;
  player.input = {
    x: 0, z: 0, attack: false, skill: null, respawn: false, facing: null,
    dash: false, dashBack: false, evasive: 0, ultimate: false, block: false
  };
}

function damagePlayer(target, damage, now, attacker = null) {
  if (target.dead || target.invulnerableUntil > now || target.jackpotUntil > now) return 0;
  if (target.input.block && target.stun <= 0) damage *= 0.2;
  const dealt = Math.min(target.hp, damage);
  target.hp = Math.max(0, target.hp - dealt);
  if (dealt > 0) {
    target.evasiveCharges = 1;
    target.ultimateMeter = clamp(target.ultimateMeter + dealt * 0.0125, 0, 100);
    if (attacker && !attacker.isDummy) {
      attacker.evasiveCharges = 1;
      attacker.ultimateMeter = clamp(attacker.ultimateMeter + dealt * 0.025, 0, 100);
    }
  }
  if (target.hp === 0) {
    target.dead = true;
    target.blocking = false;
    if (target.isDummy) target.respawnAt = now + 1800;
  }
  return dealt;
}

function isBehindTarget(attacker, target) {
  const dx = attacker.x - target.x;
  const dz = attacker.z - target.z;
  const distance = Math.hypot(dx, dz);
  if (!distance) return false;
  const facingX = Math.sin(target.angle);
  const facingZ = Math.cos(target.angle);
  return (dx * facingX + dz * facingZ) / distance < -0.35;
}

function resolveOverdriveHit(room, player, matchPlayers, now) {
  const damage = 75 * (player.jackpotUntil > now ? 1.5 :
    player.ultimateType === 'void-mage' ? 1.5 : 1);
  const hits = [];
  player.skillCooldown[2] = BLACK_FLASH_SKILL_COOLDOWN;
  for (const target of matchPlayers.values()) {
    if (target.id === player.id || target.dead) continue;
    if (Math.hypot(target.x - player.x, target.z - player.z) > 4.5) continue;
    const blocked = target.input.block && target.stun <= 0;
    if (damagePlayer(target, damage, now, player) > 0) {
      if (!blocked) target.stun = Math.max(target.stun, 0.4);
      hits.push({ x: target.x, z: target.z, blocked });
    }
  }
  emitCombatFx(room, {
    type: 'overdrive',
    id: player.id,
    fighter: player.fighter,
    x: player.x,
    z: player.z,
    angle: player.angle,
    hits
  });
  if (hits.length > 0) {
    player.blackFlashVariantUntil = now + BLACK_FLASH_CHAIN_WINDOW;
    player.blackFlashVariantReadyAt = now + BLACK_FLASH_CHAIN_DELAY;
    player.skillCooldown[2] = 0;
  }
}

function resolveBlackFlash(room, player, matchPlayers, now) {
  let target = null;
  let nearestDistance = 7.5;
  for (const candidate of matchPlayers.values()) {
    if (candidate.id === player.id || candidate.dead) continue;
    const distance = Math.hypot(candidate.x - player.x, candidate.z - player.z);
    if (distance < nearestDistance) {
      target = candidate;
      nearestDistance = distance;
    }
  }
  if (!target) {
    player.blackFlashChain = 0;
    player.blackFlashUntil = 0;
    player.blackFlashQueued = false;
    player.blackFlashVariantUntil = 0;
    player.blackFlashVariantReadyAt = 0;
    player.skillCooldown[2] = BLACK_FLASH_SKILL_COOLDOWN;
    return;
  }

  const backHit = isBehindTarget(player, target);
  const chainHit = backHit ? player.blackFlashChain + 1 : 0;
  const damage = backHit ? BLACK_FLASH_CHAIN_DAMAGE[chainHit - 1] : BLACK_FLASH_FRONT_DAMAGE;
  const power = player.jackpotUntil > now ? 1.5 :
    player.ultimateType === 'brawler' ? 1.3 : 1;
  const dealt = damagePlayer(target, damage * power, now, player);
  if (dealt <= 0) {
    player.blackFlashChain = 0;
    player.blackFlashUntil = 0;
    player.blackFlashQueued = false;
    player.blackFlashVariantUntil = 0;
    player.blackFlashVariantReadyAt = 0;
    player.skillCooldown[2] = BLACK_FLASH_SKILL_COOLDOWN;
    return;
  }

  const blocked = target.input.block && target.stun <= 0;
  if (!blocked && !target.dead) target.stun = Math.max(target.stun, 0.48);
  if (!backHit && !target.dead) {
    const dx = target.x - player.x;
    const dz = target.z - player.z;
    const distance = Math.hypot(dx, dz) || 1;
    target.x += dx / distance * 4.2;
    target.z += dz / distance * 4.2;
    const radius = Math.hypot(target.x, target.z);
    if (radius > ARENA_RADIUS) {
      target.x *= ARENA_RADIUS / radius;
      target.z *= ARENA_RADIUS / radius;
    }
  }

  emitCombatFx(room, {
    type: 'blackflash',
    id: player.id,
    targetId: target.id,
    fighter: player.fighter,
    x: target.x,
    z: target.z,
    backHit,
    chainHit,
    damage: dealt,
    blocked
  });

  player.blackFlashQueued = false;
  player.blackFlashVariantUntil = 0;
  player.blackFlashVariantReadyAt = 0;
  if (backHit && chainHit < 4) {
    player.blackFlashChain = chainHit;
    player.blackFlashUntil = now + BLACK_FLASH_CHAIN_WINDOW;
    player.blackFlashReadyAt = now + BLACK_FLASH_CHAIN_DELAY;
    player.skillCooldown[2] = 0;
  } else {
    player.blackFlashChain = 0;
    player.blackFlashUntil = 0;
    player.blackFlashReadyAt = 0;
    player.skillCooldown[2] = BLACK_FLASH_SKILL_COOLDOWN;
  }
}

function startMatch(room) {
  if (!room || room.members.size === 0 || room.match?.started) return;

  const entries = [...room.members.entries()];
  const matchPlayers = new Map();
  entries.forEach(([socketId, member], index) => {
    const soloSpawn = entries.length === 1;
    const angle = soloSpawn ? Math.PI / 2 : (index / entries.length) * Math.PI * 2;
    const radius = soloSpawn ? 5 : 8;
    matchPlayers.set(
      socketId,
      makeMatchPlayer(
        socketId,
        member,
        soloSpawn ? 0 : Math.cos(angle) * radius,
        soloSpawn ? 5 : Math.sin(angle) * radius,
        soloSpawn ? Math.PI : angle
      )
    );
  });
  const dummy = makeTrainingDummy(room.id);
  matchPlayers.set(dummy.id, dummy);

  room.match = { started: true, players: matchPlayers };
  io.to(room.id).emit('match:started', matchStartPayload(room));

  let last = Date.now();
  const interval = setInterval(() => {
    if (!room.match?.started) return;
    const now = Date.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    for (const player of matchPlayers.values()) {
      player.skillCooldown = player.skillCooldown.map(value => Math.max(0, value - dt));
      if (player.blackFlashChain > 0 && player.blackFlashUntil <= now) {
        player.blackFlashChain = 0;
        player.blackFlashReadyAt = 0;
        player.blackFlashQueued = false;
        player.blackFlashVariantUntil = 0;
        player.blackFlashVariantReadyAt = 0;
        player.skillCooldown[2] = BLACK_FLASH_SKILL_COOLDOWN;
      } else if (player.blackFlashVariantUntil > 0 &&
          player.blackFlashVariantUntil <= now) {
        player.blackFlashVariantUntil = 0;
        player.blackFlashVariantReadyAt = 0;
        player.blackFlashQueued = false;
        player.skillCooldown[2] = BLACK_FLASH_SKILL_COOLDOWN;
      }
      player.stun = Math.max(0, player.stun - dt);
      player.dashTimer = Math.max(0, player.dashTimer - dt);
      player.dashCooldown = Math.max(0, player.dashCooldown - dt);
      player.evasiveTimer = Math.max(0, player.evasiveTimer - dt);
      if (player.ultimateUntil <= now) player.ultimateType = null;
      if (player.dead) {
        if (player.isDummy) {
          if (now < player.respawnAt) continue;
        } else if (!player.input.respawn) {
          continue;
        }
        respawnPlayer(player, now);
      }

      const input = player.input;
      input.respawn = false;
      if (Number.isFinite(input.facing)) player.angle = input.facing;

      let usedEvasive = false;
      const evasiveSide = Math.sign(Number(input.evasive) || 0);
      if (evasiveSide && player.stun > 0 && player.evasiveCharges > 0) {
        const rightX = Math.cos(player.angle);
        const rightZ = -Math.sin(player.angle);
        player.evasiveDirection = {
          x: rightX * evasiveSide,
          z: rightZ * evasiveSide
        };
        player.evasiveCharges = 0;
        player.evasiveTimer = 0.2;
        player.stun = 0;
        usedEvasive = true;
      }

      if (input.dash && !player.dashWasDown && !usedEvasive &&
          player.stun <= 0 && !player.blocking && player.dashCooldown <= 0) {
        player.dashTimer = 0.22;
        player.dashCooldown = 0.9;
        player.dashHit = false;
        player.dashBack = Boolean(input.dashBack);
        emitCombatFx(room, {
          type: 'dash',
          id: player.id,
          x: player.x,
          z: player.z,
          angle: player.angle,
          dashBack: player.dashBack,
          fighter: player.fighter
        });
      }
      player.dashWasDown = Boolean(input.dash);

      if (input.ultimate && player.ultimateMeter >= 100) {
        player.ultimateMeter = 0;
        player.ultimateUntil = now + 14000;
        player.ultimateTick = now;
        if (player.fighter === 'void-mage') {
          player.ultimateType = 'void-mage';
          for (const target of matchPlayers.values()) {
            if (target.id === player.id || target.dead || target.isDummy) continue;
            if (Math.hypot(target.x - player.x, target.z - player.z) <= 18) {
              target.stun = Math.max(target.stun, 14);
              target.blocking = false;
            }
          }
        } else if (player.fighter === 'brawler') {
          player.ultimateType = 'brawler';
        } else {
          player.ultimateType = 'gambler';
          if (Math.random() < 0.3) player.jackpotUntil = now + 60000;
        }
        emitCombatFx(room, {
          type: 'ultimate',
          id: player.id,
          fighter: player.fighter,
          x: player.x,
          z: player.z,
          angle: player.angle
        });
      }

      player.blocking = Boolean(input.block && player.stun <= 0 &&
        player.dashTimer <= 0 && player.evasiveTimer <= 0);
      if (player.ultimateType === 'brawler' && player.ultimateUntil > now &&
          player.ultimateTick <= now) {
        player.ultimateTick = now + 400;
        for (const target of matchPlayers.values()) {
          if (target.id === player.id || target.dead) continue;
          if (Math.hypot(target.x - player.x, target.z - player.z) <= 16) {
            const slashDamage = target.stun > 0 ? 10 : 4;
            const blocked = target.input.block && target.stun <= 0;
            if (damagePlayer(target, blocked ? slashDamage * 0.08 : slashDamage, now, player) > 0) {
              emitCombatFx(room, {
                type: 'domain-slash',
                id: player.id,
                targetId: target.id,
                x: target.x,
                z: target.z,
                blocked
              });
            }
          }
        }
      }

      if (player.evasiveTimer > 0) {
        player.x += player.evasiveDirection.x * 23 * dt;
        player.z += player.evasiveDirection.z * 23 * dt;
      } else if (player.dashTimer > 0) {
        const direction = player.dashBack ? -1 : 1;
        player.dashDirection = {
          x: Math.sin(player.angle) * direction,
          z: Math.cos(player.angle) * direction
        };
        player.x += player.dashDirection.x * 26 * dt;
        player.z += player.dashDirection.z * 26 * dt;
        if (!player.dashHit) {
          for (const target of matchPlayers.values()) {
            if (target.id === player.id || target.dead) continue;
            if (Math.hypot(target.x - player.x, target.z - player.z) <= 2.8) {
              player.dashHit = true;
              const blocked = target.input.block && target.stun <= 0;
              if (damagePlayer(target, player.basic * 0.55 *
                (player.jackpotUntil > now ? 1.5 : 1), now, player) > 0 && !blocked) {
                target.stun = Math.max(target.stun, 0.55);
              }
              emitCombatFx(room, {
                type: 'dash-hit',
                id: player.id,
                targetId: target.id,
                x: target.x,
                z: target.z,
                blocked,
                fighter: player.fighter
              });
              break;
            }
          }
        }
      } else if (player.stun <= 0 && !player.blocking) {
        let x = clamp(Number(input.x) || 0, -1, 1);
        let z = clamp(Number(input.z) || 0, -1, 1);
        if (x !== 0 || z !== 0) {
          const length = Math.hypot(x, z) || 1;
          x /= length;
          z /= length;
          player.x += x * player.move * dt;
          player.z += z * player.move * dt;
          if (!Number.isFinite(input.facing)) player.angle = Math.atan2(x, z);
        }
      }
      const radius = Math.hypot(player.x, player.z);
      if (radius > ARENA_RADIUS) {
        player.x *= ARENA_RADIUS / radius;
        player.z *= ARENA_RADIUS / radius;
      }

      if (input.attack && player.stun <= 0 &&
          !player.blocking && player.dashTimer <= 0 && !usedEvasive) {
        const hits = [];
        for (const target of matchPlayers.values()) {
          if (target.id === player.id || target.dead) continue;
          if (Math.hypot(target.x - player.x, target.z - player.z) <= 2.8) {
            const blocked = target.input.block && target.stun <= 0;
            const power = player.jackpotUntil > now ? 1.5 :
              player.ultimateType === 'void-mage' ? 1.5 :
                player.ultimateType === 'brawler' ? 1.3 : 1;
            if (damagePlayer(target, player.basic * power, now, player) > 0) {
              if (!blocked) target.stun = Math.max(target.stun, 0.25);
              hits.push({ x: target.x, z: target.z, blocked });
            }
          }
        }
        emitCombatFx(room, {
          type: 'm1',
          id: player.id,
          fighter: player.fighter,
          x: player.x,
          z: player.z,
          angle: player.angle,
          hits
        });
      }

      const skillIndex = input.skill === null ? -1 : Number(input.skill);
      const isBrawlerOverdrive = player.fighter === 'brawler' && skillIndex === 2;
      if (isBrawlerOverdrive &&
          (player.blackFlashChain > 0 || player.blackFlashVariantUntil > now)) {
        player.blackFlashQueued = true;
      } else if (isBrawlerOverdrive && player.skillCooldown[2] <= 0) {
        player.overdriveQueued = true;
      }
      if (player.fighter === 'brawler' && player.blackFlashQueued &&
          player.stun <= 0 && !player.blocking && player.dashTimer <= 0 &&
          (player.blackFlashChain > 0
            ? player.blackFlashReadyAt <= now
            : player.blackFlashVariantUntil > now &&
              player.blackFlashVariantReadyAt <= now)) {
        resolveBlackFlash(room, player, matchPlayers, now);
      }
      if (player.fighter === 'brawler' && player.overdriveQueued) {
        if (player.stun <= 0 && !player.blocking && player.dashTimer <= 0 &&
            player.blackFlashChain === 0 && player.blackFlashVariantUntil <= now &&
            player.skillCooldown[2] <= 0) {
          player.overdriveQueued = false;
          resolveOverdriveHit(room, player, matchPlayers, now);
        } else if (player.stun > 0 || player.blocking || player.skillCooldown[2] > 0) {
          player.overdriveQueued = false;
        }
      }
      if (Number.isInteger(skillIndex) && skillIndex >= 0 && skillIndex <= 3 &&
          !(player.fighter === 'brawler' && skillIndex === 2) &&
          player.stun <= 0 && !player.blocking) {
        if (player.skillCooldown[skillIndex] <= 0) {
          const cooldowns = [2.5, 5, 7, 14];
          const cooldownMultiplier = player.ultimateType === 'void-mage' ? 0.65 : 1;
          player.skillCooldown[skillIndex] = cooldowns[skillIndex] * cooldownMultiplier;
          const damage = [55, 90, 75, 160][skillIndex] *
            (player.jackpotUntil > now ? 1.5 : player.ultimateType === 'void-mage' ? 1.5 : 1);
          const hits = [];
          for (const target of matchPlayers.values()) {
            if (target.id === player.id || target.dead) continue;
            if (Math.hypot(target.x - player.x, target.z - player.z) <= (skillIndex === 3 ? 6 : 4.5)) {
              const blocked = target.input.block && target.stun <= 0;
              if (damagePlayer(target, damage, now, player) > 0) {
                if (!blocked) target.stun = Math.max(target.stun, 0.4);
                hits.push({ x: target.x, z: target.z, blocked });
              }
            }
          }
          emitCombatFx(room, {
            type: 'skill',
            id: player.id,
            fighter: player.fighter,
            skill: skillIndex,
            x: player.x,
            z: player.z,
            angle: player.angle,
            hits
          });
        }
      }
      input.attack = false;
      input.skill = null;
      input.ultimate = false;
    }

    emitMatchState(room);
  }, 50);
  room.matchInterval = interval;
  matchLoops.set(room.id, interval);
}

function makeCode() {
  return randomBytes(3).toString('hex').toUpperCase();
}

function cleanName(name) {
  return String(name || 'Player')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 20) || 'Player';
}

function cleanFighter(fighter) {
  const id = String(fighter || '');
  return validFighters.has(id) ? id : 'void-mage';
}

function publicRooms() {
  return [...rooms.values()]
    .filter(room => !room.isPrivate)
    .map(room => ({
      id: room.id,
      name: room.name,
      players: room.members.size,
      maxPlayers: room.maxPlayers
    }));
}

function updateLobbies() {
  io.emit('lobbies:update', publicRooms());
}

function leaveRoom(socket) {
  const roomId = socket.data.roomId;
  if (!roomId) return;

  const room = rooms.get(roomId);

  if (room) {
    room.members.delete(socket.id);
    room.match?.players.delete(socket.id);
    socket.leave(roomId);

    if (room.members.size === 0) {
      rooms.delete(roomId);
      stopMatch(room);
    } else {
      emitMatchState(room);
    }
  }

  socket.data.roomId = null;
  updateLobbies();
}

function joinRoom(socket, room, player) {
  if (!room) {
    socket.emit('room:error', 'Room not found.');
    return;
  }

  if (room.members.size >= room.maxPlayers && !room.members.has(socket.id)) {
    socket.emit('room:error', 'This room is full.');
    return;
  }

  if (socket.data.roomId === room.id && room.members.has(socket.id)) {
    socket.emit('room:joined', {
      name: room.name,
      isPrivate: room.isPrivate,
      code: room.code,
      maxPlayers: room.maxPlayers
    });
    if (room.match?.started) socket.emit('match:started', matchStartPayload(room));
    return;
  }

  const matchAlreadyRunning = Boolean(room.match?.started);
  leaveRoom(socket);

  const member = {
    uid: String(player.uid || socket.id).slice(0, 100),
    name: cleanName(player.name),
    fighter: cleanFighter(player.fighter)
  };

  room.members.set(socket.id, member);
  socket.data.roomId = room.id;
  socket.join(room.id);

  socket.emit('room:joined', {
    name: room.name,
    isPrivate: room.isPrivate,
    code: room.code,
    maxPlayers: room.maxPlayers
  });

  if (matchAlreadyRunning) {
    const index = room.members.size - 1;
    const angle = (index / MAX_PLAYERS) * Math.PI * 2;
    room.match.players.set(
      socket.id,
      makeMatchPlayer(
        socket.id,
        member,
        Math.cos(angle) * 8,
        Math.sin(angle) * 8,
        angle
      )
    );
    socket.emit('match:started', matchStartPayload(room));
    emitMatchState(room);
  } else {
    startMatch(room);
  }

  updateLobbies();
}

function createRoom(socket, player, isPrivate) {
  const id = randomBytes(8).toString('hex');

  const room = {
    id,
    name: isPrivate ? 'Private Match' : 'Public Match',
    isPrivate,
    code: isPrivate ? makeCode() : null,
    maxPlayers: MAX_PLAYERS,
    members: new Map()
  };

  rooms.set(id, room);
  joinRoom(socket, room, player);
}

io.on('connection', socket => {
  console.log('Player connected:', socket.id);

  socket.on('profile:hello', profile => {
    const player = {
      uid: String(profile?.uid || '').slice(0, 100),
      name: cleanName(profile?.name)
    };

    players.set(socket.id, player);
  });

  socket.on('lobbies:list', () => {
    socket.emit('lobbies:update', publicRooms());
  });

  socket.on('room:join-public', data => {
    const room = rooms.get(data?.id);

    if (!room || room.isPrivate) {
      socket.emit('room:error', 'Public room not found.');
      return;
    }

    joinRoom(socket, room, data?.player || {});
  });

  socket.on('room:quick-play', data => {
    const room = [...rooms.values()].find(
      r => !r.isPrivate && r.members.size < r.maxPlayers
    );

    if (room) {
      joinRoom(socket, room, data?.player || {});
    } else {
      createRoom(socket, data?.player || {}, false);
    }
  });

  socket.on('room:create-private', data => {
    createRoom(socket, data?.player || {}, true);
  });

  socket.on('room:join-private', data => {
    const code = String(data?.code || '')
      .trim()
      .toUpperCase();

    const room = [...rooms.values()].find(
      r => r.isPrivate && r.code === code
    );

    if (!room) {
      socket.emit('room:error', 'Invalid room code.');
      return;
    }

    joinRoom(socket, room, data?.player || {});
  });

  socket.on('room:leave', () => leaveRoom(socket));

  socket.on('match:input', input => {
    const roomId = socket.data.roomId;
    const room = rooms.get(roomId);
    const player = room?.match?.players?.get(socket.id);
    if (!player) return;
    const attack = Boolean(input?.attack) || player.input.attack;
    if (player.fighter === 'brawler' && input?.skill === 2) {
      if (player.blackFlashChain > 0 || player.blackFlashVariantUntil > Date.now()) {
        player.blackFlashQueued = true;
      } else if (player.skillCooldown[2] <= 0) {
        player.overdriveQueued = true;
      }
    }
    player.input = {
      x: clamp(Number(input?.x) || 0, -1, 1),
      z: clamp(Number(input?.z) || 0, -1, 1),
      attack,
      skill: Number.isInteger(input?.skill) ? input.skill : null,
      respawn: Boolean(input?.respawn),
      dash: Boolean(input?.dash),
      dashBack: Boolean(input?.dashBack),
      evasive: clamp(Number(input?.evasive) || 0, -1, 1),
      ultimate: Boolean(input?.ultimate),
      block: Boolean(input?.block),
      facing: Number.isFinite(input?.facing) ? input.facing : null
    };
  });

  socket.on('friend:request', () => {
    socket.emit(
      'friend:notice',
      'Friend requests are not implemented yet.'
    );
  });

  socket.on('disconnect', () => {
    leaveRoom(socket);
    players.delete(socket.id);
    console.log('Player disconnected:', socket.id);
  });
});

app.get('/', (req, res) => {
  res.send('Sorcerer Showdown server is running!');
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on port ${PORT}`);
});
