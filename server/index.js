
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

const rooms = new Map();
const players = new Map();
const validFighters = new Set(['void-mage', 'brawler', 'gambler']);
const matchLoops = new Map();

const fighterStats = {
  'void-mage': { hp: 900, move: 6.5, basic: 35, color: 0x1679bd },
  brawler: { hp: 1100, move: 7.5, basic: 45, color: 0xe87b2d },
  gambler: { hp: 1000, move: 6.8, basic: 40, color: 0x2abe72 }
};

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

function startMatch(socket, room) {
  if (!room || room.ownerId !== socket.id) {
    socket.emit('room:error', 'Only the room owner can start.');
    return;
  }
  if (room.members.size === 0) {
    socket.emit('room:error', 'Join the lobby before starting.');
    return;
  }
  if (room.match?.started) return;

  const entries = [...room.members.entries()];
  const soloTraining = entries.length === 1;
  const matchPlayers = new Map();
  entries.forEach(([socketId, member], index) => {
    const fighterId = cleanFighter(member.fighter);
    const stats = fighterStats[fighterId];
    const angle = (index / entries.length) * Math.PI * 2;
    const radius = entries.length > 1 ? 8 : 0;
    matchPlayers.set(socketId, {
      id: socketId,
      uid: member.uid,
      name: member.name,
      fighter: fighterId,
      x: soloTraining ? 0 : Math.cos(angle) * radius,
      z: soloTraining ? 4 : Math.sin(angle) * radius,
      hp: stats.hp,
      maxHp: stats.hp,
      move: stats.move,
      basic: stats.basic,
      dead: false,
      angle: soloTraining ? Math.PI : angle,
      attackCooldown: 0,
      skillCooldown: [0, 0, 0, 0],
      isDummy: false,
      input: { x: 0, z: 0, attack: false, skill: null }
    });
  });

  if (soloTraining) {
    const id = `training-dummy:${room.id}`;
    matchPlayers.set(id, {
      id,
      uid: null,
      name: 'Training Dummy',
      fighter: 'training-dummy',
      x: 0,
      z: -4,
      hp: 250,
      maxHp: 250,
      move: 0,
      basic: 0,
      dead: false,
      angle: 0,
      attackCooldown: 0,
      skillCooldown: [0, 0, 0, 0],
      isDummy: true,
      input: { x: 0, z: 0, attack: false, skill: null }
    });
  }

  room.match = { started: true, players: matchPlayers };
  updateLobbies();
  io.to(room.id).emit('match:started', {
    roomId: room.id,
    players: [...matchPlayers.values()].map(player => ({
      id: player.id,
      name: player.name,
      fighter: player.fighter,
      isDummy: player.isDummy,
      x: player.x,
      z: player.z,
      hp: player.hp,
      maxHp: player.maxHp,
      dead: player.dead
    }))
  });

  let last = Date.now();
  const interval = setInterval(() => {
    if (!room.match?.started) return;
    const now = Date.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    for (const player of matchPlayers.values()) {
      player.attackCooldown = Math.max(0, player.attackCooldown - dt);
      player.skillCooldown = player.skillCooldown.map(value => Math.max(0, value - dt));
      if (player.dead) continue;

      const input = player.input;
      let x = clamp(Number(input.x) || 0, -1, 1);
      let z = clamp(Number(input.z) || 0, -1, 1);
      if (x !== 0 || z !== 0) {
        const length = Math.hypot(x, z) || 1;
        x /= length;
        z /= length;
        player.x += x * player.move * dt;
        player.z += z * player.move * dt;
        const radius = Math.hypot(player.x, player.z);
        if (radius > 17) {
          player.x *= 17 / radius;
          player.z *= 17 / radius;
        }
        player.angle = Math.atan2(x, z);
      }

      if (input.attack && player.attackCooldown <= 0) {
        player.attackCooldown = 0.42;
        for (const target of matchPlayers.values()) {
          if (target.id === player.id || target.dead) continue;
          if (Math.hypot(target.x - player.x, target.z - player.z) <= 2.8) {
            target.hp = Math.max(0, target.hp - player.basic);
            if (target.hp <= 0) target.dead = true;
          }
        }
      }

      const skillIndex = input.skill === null ? -1 : Number(input.skill);
      if (Number.isInteger(skillIndex) && skillIndex >= 0 && skillIndex <= 3) {
        if (player.skillCooldown[skillIndex] <= 0) {
          const cooldowns = [2.5, 5, 7, 14];
          player.skillCooldown[skillIndex] = cooldowns[skillIndex];
          const damage = [55, 90, 75, 160][skillIndex];
          for (const target of matchPlayers.values()) {
            if (target.id === player.id || target.dead) continue;
            if (Math.hypot(target.x - player.x, target.z - player.z) <= (skillIndex === 3 ? 6 : 4.5)) {
              target.hp = Math.max(0, target.hp - damage);
              if (target.hp <= 0) target.dead = true;
            }
          }
        }
      }
      input.attack = false;
      input.skill = null;
    }

    io.to(room.id).emit('match:state', {
      players: [...matchPlayers.values()].map(player => ({
        id: player.id,
        name: player.name,
        fighter: player.fighter,
        isDummy: player.isDummy,
        x: Number(player.x.toFixed(3)),
        z: Number(player.z.toFixed(3)),
        hp: player.hp,
        maxHp: player.maxHp,
        dead: player.dead,
        angle: Number(player.angle.toFixed(3)),
        attackCooldown: Number(player.attackCooldown.toFixed(2)),
        skillCooldown: player.skillCooldown.map(value => Number(value.toFixed(2)))
      }))
    });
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
    .filter(room => !room.isPrivate && !room.match?.started)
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

function roomMembers(room) {
  return [...room.members.entries()].map(([socketId, player]) => ({
    name: player.name,
    fighter: player.fighter,
    isOwner: socketId === room.ownerId
  }));
}

function updateMembers(room) {
  io.to(room.id).emit('room:members', roomMembers(room));
}

function leaveRoom(socket) {
  const roomId = socket.data.roomId;
  if (!roomId) return;

  const room = rooms.get(roomId);

  if (room) {
    room.members.delete(socket.id);
    socket.leave(roomId);

    if (room.members.size === 0) {
      rooms.delete(roomId);
      stopMatch(room);
    } else {
      if (room.ownerId === socket.id) {
        room.ownerId = room.members.keys().next().value;
      }
      updateMembers(room);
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

  if (room.match?.started && !room.members.has(socket.id)) {
    socket.emit('room:error', 'This match has already started.');
    return;
  }

  if (room.members.size >= room.maxPlayers && !room.members.has(socket.id)) {
    socket.emit('room:error', 'This room is full.');
    return;
  }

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
    maxPlayers: room.maxPlayers,
    members: roomMembers(room)
  });

  updateMembers(room);
  updateLobbies();
}

function createRoom(socket, player, isPrivate) {
  const id = randomBytes(8).toString('hex');

  const room = {
    id,
    name: isPrivate ? 'Private Match' : 'Public Match',
    isPrivate,
    code: isPrivate ? makeCode() : null,
    ownerId: socket.id,
    maxPlayers: MAX_PLAYERS,
    members: new Map()
  };

  rooms.set(id, room);
  joinRoom(socket, room, player);

  if (isPrivate) {
    socket.emit('room:joined', {
      name: room.name,
      isPrivate: true,
      code: room.code,
      maxPlayers: room.maxPlayers,
      members: roomMembers(room)
    });
  }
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
      r => !r.isPrivate && !r.match?.started && r.members.size < r.maxPlayers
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

  socket.on('room:start', () => {
    const room = rooms.get(socket.data.roomId);
    startMatch(socket, room);
  });

  socket.on('match:input', input => {
    const roomId = socket.data.roomId;
    const room = rooms.get(roomId);
    const player = room?.match?.players?.get(socket.id);
    if (!player || player.dead) return;
    player.input = {
      x: clamp(Number(input?.x) || 0, -1, 1),
      z: clamp(Number(input?.z) || 0, -1, 1),
      attack: Boolean(input?.attack),
      skill: Number.isInteger(input?.skill) ? input.skill : null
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
