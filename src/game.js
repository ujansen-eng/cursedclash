import * as THREE from 'three';

const ARENA_RADIUS = 17;
const MAX_GUARD = 100;
const DODGE_COOLDOWN = 1.2;
const PARRY_WINDOW = 0.22;

const ROSTER = {
  'Void Mage': {
    hp: 900, move: 6.5, basic: 35, basicRate: 0.45, color: 0x1679bd, hair: 0xf2f6ff, barrier: true,
    skills: [
      { name: 'Repel Blast', kind: 'projectile', cd: 5, damage: 100, speed: 26, size: 0.8, color: 0xff3f57, knock: 17, stun: 0.5 },
      { name: 'Gravity Pull', kind: 'projectile', cd: 6, damage: 60, speed: 15, size: 0.9, color: 0x39b7ff, knock: -14, stun: 0.6 },
      { name: 'Warp Step', kind: 'blink', cd: 7, damage: 75, color: 0x44e5e5 },
      { name: 'Twin Orb', kind: 'fusion', cd: 22, damage: 380, speed: 30, size: 2, color: 0xa664ff, knock: 24, stun: 1.2 }
    ]
  },
  Brawler: {
    hp: 1100, move: 7.5, basic: 45, basicRate: 0.35, color: 0xe87b2d, hair: 0xf17fbd, spark: true,
    skills: [
      { name: 'Dash Punch', kind: 'dash', cd: 4, damage: 80, speed: 34, color: 0xff8a38 },
      { name: 'Ground Slam', kind: 'slam', cd: 8, damage: 120, radius: 5, color: 0xa56737, knock: 10, stun: 1 },
      { name: 'Overdrive Hit', kind: 'crit', cd: 9, damage: 90, bonus: 45, color: 0xff384e },
      { name: 'Flurry', kind: 'flurry', cd: 14, damage: 260, hits: 6, color: 0xffdf46 }
    ]
  },
  Gambler: {
    hp: 1000, move: 6.8, basic: 40, basicRate: 0.4, color: 0x2abe72, hair: 0xf4d33e,
    skills: [
      { name: 'Card Toss', kind: 'projectile', cd: 2.5, damage: 55, speed: 26, size: 0.5, color: 0xffe252, knock: 4, stun: 0.2 },
      { name: 'Pachinko Barrage', kind: 'barrage', cd: 8, damage: 40, speed: 20, size: 0.45, color: 0xe75aff, knock: 5, stun: 0.2 },
      { name: 'Shutter Dash', kind: 'dash', cd: 5, damage: 70, speed: 30, color: 0x7dff67 },
      { name: 'Lucky Streak', kind: 'gamble', cd: 20, color: 0xffc43d }
    ]
  }
};

const $ = (selector, root) => root.querySelector(selector);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

class SoloFight {
  constructor(screen, character, onExit) {
    this.screen = screen;
    this.onExit = onExit;
    this.character = ROSTER[character] ? character : 'Void Mage';
    this.keys = new Set();
    this.projectiles = [];
    this.effects = [];
    this.previousTime = 0;
    this.animationFrame = 0;
    this.finished = false;
    this.ended = false;
    this.roundStart = 2;
    this.cpuThink = 1.3;
    this.flashMessage = 1.2;
    this.setUpScreen();
    this.setUpScene();
    this.player = this.makeFighter(this.character, true, new THREE.Vector3(0, 0, 7));
    const enemyName = Object.keys(ROSTER).find(name => name !== this.character);
    this.enemy = this.makeFighter(enemyName, false, new THREE.Vector3(0, 0, -7));
    this.player.opponent = this.enemy;
    this.enemy.opponent = this.player;
    this.makeAbilityButtons();
    this.bindInput();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.screen);
    this.resize();
    this.say('GET READY');
    this.loop = this.loop.bind(this);
    this.animationFrame = requestAnimationFrame(this.loop);
  }

  setUpScreen() {
    this.screen.innerHTML = `
      <div class="game-world" id="game-world"></div>
      <div class="game-topbar">
        <button class="game-exit" id="exit-game" type="button">EXIT MATCH</button>
        <div class="game-brand">SORCERER <b>SHOWDOWN</b><small>SOLO ARENA · VS CPU</small></div>
        <div class="game-live"><i></i> FIGHT</div>
      </div>
      <div class="fight-health">
        <div class="health-card player-health">
          <div class="health-label"><span id="player-name"></span><b id="player-hp-text"></b></div>
          <div class="health-track"><i id="player-hp"></i></div>
          <div class="guard-track"><i id="player-guard"></i></div>
        </div>
        <div class="fight-vs">VS</div>
        <div class="health-card enemy-health">
          <div class="health-label"><span id="enemy-name"></span><b id="enemy-hp-text"></b></div>
          <div class="health-track"><i id="enemy-hp"></i></div>
          <div class="guard-track"><i id="enemy-guard"></i></div>
        </div>
      </div>
      <div class="fight-message" id="fight-message">FIGHT!</div>
      <div class="game-bottom">
        <div class="game-status" id="game-status"></div>
        <div class="game-abilities" id="game-abilities"></div>
        <div class="game-controls">WASD MOVE <span>J / CLICK ATTACK</span> <span>1–4 SKILLS</span> <span>SPACE JUMP</span> <span>Q DODGE</span> <span>HOLD F BLOCK / PARRY</span></div>
      </div>`;
    this.world = $('#game-world', this.screen);
    $('#exit-game', this.screen).addEventListener('click', () => this.exit());
    $('#player-name', this.screen).textContent = `${this.character} · YOU`;
  }

  setUpScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x080d18);
    this.scene.fog = new THREE.Fog(0x080d18, 30, 65);
    this.camera = new THREE.PerspectiveCamera(43, 1, 0.1, 100);
    this.camera.position.set(0, 11, 24);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.world.appendChild(this.renderer.domElement);

    this.scene.add(new THREE.HemisphereLight(0xb6d5ff, 0x1b1827, 2.2));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.6);
    keyLight.position.set(-7, 14, 8);
    this.scene.add(keyLight);

    const addBox = (width, height, depth, material, position) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
      mesh.position.set(position[0], position[1], position[2]);
      this.scene.add(mesh);
      return mesh;
    };
    const addDisc = (radius, material, y) => {
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = y;
      this.scene.add(mesh);
      return mesh;
    };
    const groundMaterial = new THREE.MeshStandardMaterial({ color: 0x10151f, roughness: 0.94 });
    const plazaMaterial = new THREE.MeshStandardMaterial({ color: 0x263344, roughness: 0.86, metalness: 0.1 });
    const roadMaterial = new THREE.MeshStandardMaterial({ color: 0x171e29, roughness: 0.92 });
    const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x202c3b, roughness: 0.78 });
    const trimMaterial = new THREE.MeshStandardMaterial({ color: 0x33536c, emissive: 0x102d43, roughness: 0.5 });
    const windowMaterials = [
      new THREE.MeshStandardMaterial({ color: 0x45c8ff, emissive: 0x1b8ed0, emissiveIntensity: 1.1 }),
      new THREE.MeshStandardMaterial({ color: 0xffb35e, emissive: 0xbd5721, emissiveIntensity: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0xc98bff, emissive: 0x7d37b5, emissiveIntensity: 0.9 })
    ];
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(64, 64),
      groundMaterial
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.22;
    this.scene.add(floor);
    const road = new THREE.Mesh(
      new THREE.RingGeometry(ARENA_RADIUS + 2.2, 27, 64),
      roadMaterial
    );
    road.rotation.x = -Math.PI / 2;
    road.position.y = -0.12;
    this.scene.add(road);
    addDisc(ARENA_RADIUS + 2.25, plazaMaterial, -0.09);

    const plazaGrid = new THREE.GridHelper(ARENA_RADIUS * 2, 34, 0x52728a, 0x35485c);
    plazaGrid.position.y = -0.015;
    this.scene.add(plazaGrid);
    const plazaRing = new THREE.Mesh(
      new THREE.TorusGeometry(5.4, 0.09, 8, 64),
      new THREE.MeshStandardMaterial({ color: 0x5bcaff, emissive: 0x168ac4, emissiveIntensity: 0.9 })
    );
    plazaRing.rotation.x = Math.PI / 2;
    plazaRing.position.y = 0.06;
    this.scene.add(plazaRing);
    addDisc(4.9, new THREE.MeshStandardMaterial({ color: 0x1b2938, roughness: 0.6 }), 0.015);

    const laneMaterial = new THREE.MeshBasicMaterial({ color: 0x778698 });
    for (let x = -24; x <= 24; x += 4) {
      addBox(0.12, 0.015, 0.7, laneMaterial, [x, -0.095, 23.7]);
      addBox(0.12, 0.015, 0.7, laneMaterial, [x, -0.095, -23.7]);
    }

    const buildings = [
      { x: 0, z: -25, width: 15, depth: 10, height: 13, tint: 0x26394b },
      { x: 25, z: 0, width: 10, depth: 15, height: 16, tint: 0x332d42 },
      { x: 0, z: 25, width: 15, depth: 10, height: 11, tint: 0x3c3440 },
      { x: -25, z: 0, width: 10, depth: 15, height: 14, tint: 0x273c3e }
    ];
    buildings.forEach((building, index) => {
      const facade = new THREE.MeshStandardMaterial({
        color: building.tint, roughness: 0.8, metalness: 0.08
      });
      addBox(building.width, building.height, building.depth, facade,
        [building.x, building.height / 2 - 0.18, building.z]);
      addBox(building.width + 0.7, 0.38, building.depth + 0.7, trimMaterial,
        [building.x, building.height - 0.25, building.z]);

      const onZFace = building.z !== 0;
      const face = onZFace
        ? building.z + (building.z < 0 ? building.depth / 2 + 0.06 : -building.depth / 2 - 0.06)
        : building.x + (building.x < 0 ? building.width / 2 + 0.06 : -building.width / 2 - 0.06);
      const span = onZFace ? building.width : building.depth;
      const windowCount = Math.max(3, Math.floor(span / 2.3));
      for (let level = 0, y = 2.1; y < building.height - 1; level += 1, y += 2.35) {
        for (let window = 0; window < windowCount; window += 1) {
          const offset = (window - (windowCount - 1) / 2) * 2.15;
          const material = windowMaterials[(window + level + index) % windowMaterials.length];
          if (onZFace) {
            addBox(1.25, 1.15, 0.11, material, [building.x + offset, y, face]);
          } else {
            addBox(0.11, 1.15, 1.25, material, [face, y, building.z + offset]);
          }
        }
      }
      const signColor = [0x4acbff, 0xffa05b, 0xb985ff, 0x6be3ae][index];
      const signMaterial = new THREE.MeshStandardMaterial({
        color: signColor, emissive: signColor, emissiveIntensity: 1.2
      });
      if (onZFace) {
        addBox(building.width * 0.55, 0.34, 0.22, signMaterial,
          [building.x, building.height - 1.5, face]);
      } else {
        addBox(0.22, 0.34, building.depth * 0.55, signMaterial,
          [face, building.height - 1.5, building.z]);
      }
    });

    const archMaterial = new THREE.MeshStandardMaterial({
      color: 0x55caff, emissive: 0x1678ba, emissiveIntensity: 1.1, metalness: 0.35
    });
    addBox(0.42, 4.1, 0.42, archMaterial, [-3.1, 2.05, -16.4]);
    addBox(0.42, 4.1, 0.42, archMaterial, [3.1, 2.05, -16.4]);
    addBox(6.6, 0.45, 0.55, archMaterial, [0, 4.1, -16.4]);

    const lampMaterial = new THREE.MeshStandardMaterial({
      color: 0xffc971, emissive: 0xca6e20, emissiveIntensity: 1.1
    });
    for (const [x, z] of [[-13, -13], [13, -13], [-13, 13], [13, 13]]) {
      addBox(0.18, 3.2, 0.18, trimMaterial, [x, 1.6, z]);
      addBox(0.85, 0.16, 0.22, lampMaterial, [x, 3.25, z]);
      addBox(2.2, 0.34, 0.8, wallMaterial, [x + (x < 0 ? 1 : -1), 0.18, z]);
    }
    this.clock = new THREE.Clock();
  }

  makeFighter(name, isPlayer, position) {
    const data = ROSTER[name];
    const root = new THREE.Group();
    root.position.copy(position);
    this.scene.add(root);
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: data.color, roughness: 0.56, metalness: 0.12 });
    const skinMaterial = new THREE.MeshStandardMaterial({ color: 0xe7c99e, roughness: 0.78 });
    const pantsMaterial = new THREE.MeshStandardMaterial({ color: 0x202c44, roughness: 0.8 });
    const hairMaterial = new THREE.MeshStandardMaterial({ color: data.hair, emissive: data.hair, emissiveIntensity: 0.15 });
    const parts = [];
    const addPart = (geometry, material, pos, parent = root) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(pos[0], pos[1], pos[2]);
      parent.add(mesh);
      parts.push(mesh);
      return mesh;
    };
    addPart(new THREE.BoxGeometry(0.95, 1.18, 0.56), bodyMaterial, [0, 1.38, 0]);
    addPart(new THREE.BoxGeometry(0.7, 0.7, 0.68), skinMaterial, [0, 2.28, 0]);
    addPart(new THREE.BoxGeometry(0.77, 0.18, 0.74), hairMaterial, [0, 2.72, 0]);
    addPart(new THREE.BoxGeometry(0.09, 0.09, 0.03), new THREE.MeshBasicMaterial({ color: 0x121722 }), [-0.14, 2.31, 0.35]);
    addPart(new THREE.BoxGeometry(0.09, 0.09, 0.03), new THREE.MeshBasicMaterial({ color: 0x121722 }), [0.14, 2.31, 0.35]);
    const arms = [];
    const legs = [];
    for (const side of [-1, 1]) {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 0.67, 1.95, 0);
      root.add(armPivot);
      addPart(new THREE.BoxGeometry(0.36, 0.9, 0.38), skinMaterial, [0, -0.43, 0], armPivot);
      arms.push(armPivot);
      const legPivot = new THREE.Group();
      legPivot.position.set(side * 0.24, 0.9, 0);
      root.add(legPivot);
      addPart(new THREE.BoxGeometry(0.4, 0.9, 0.42), pantsMaterial, [0, -0.43, 0], legPivot);
      legs.push(legPivot);
    }
    const aura = new THREE.PointLight(data.color, 2.5, 6);
    aura.position.y = 2;
    root.add(aura);
    const shield = new THREE.Mesh(
      new THREE.SphereGeometry(1, 18, 12),
      new THREE.MeshBasicMaterial({ color: 0x42bfff, transparent: true, opacity: 0.22, wireframe: true })
    );
    shield.scale.set(1.25, 1.55, 0.7);
    shield.position.set(0, 1.45, 0);
    shield.visible = false;
    root.add(shield);

    return {
      name, isPlayer, data, root, parts, arms, legs, shield, position: root.position,
      maxHp: data.hp, hp: data.hp, guard: MAX_GUARD, cooldowns: [0, 0, 0, 0],
      velocity: new THREE.Vector3(), verticalVelocity: 0, grounded: true,
      stun: 0, dodgeTimer: 0, dodgeCooldown: 0, blocking: false, blockTimer: 0,
      wantBlock: false, barrierCooldown: 0, counterTimer: 0, buffTimer: 0, zoneTimer: 0,
      flashTimer: 0, basicCooldown: 0, combo: 0, comboTimer: 0, lastHitTime: -99,
      clock: 0, spark: false, pity: 0, dashTimer: 0, dashDamage: 0, dashHit: false,
      flurryTimer: 0, flurryHits: 0, fusionTimer: 0, fusionSkill: null,
      moving: false, walkTime: 0, dead: false
    };
  }

  makeAbilityButtons() {
    const abilities = $('#game-abilities', this.screen);
    this.player.data.skills.forEach((skill, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ability-button';
      button.innerHTML = `<span class="ability-key">${index + 1}</span><b>${skill.name}</b><small>READY</small>`;
      button.addEventListener('click', () => this.cast(this.player, index));
      abilities.appendChild(button);
      this.player.cooldownElements = this.player.cooldownElements || [];
      this.player.cooldownElements.push(button);
    });
    const dodge = document.createElement('button');
    dodge.type = 'button';
    dodge.className = 'ability-button utility';
    dodge.innerHTML = '<span class="ability-key">Q</span><b>Dodge</b><small>READY</small>';
    dodge.addEventListener('click', () => this.dodge(this.player));
    abilities.appendChild(dodge);
    this.player.dodgeElement = dodge;
    const block = document.createElement('button');
    block.type = 'button';
    block.className = 'ability-button utility';
    block.innerHTML = '<span class="ability-key">F</span><b>Block</b><small>HOLD</small>';
    block.addEventListener('pointerdown', event => {
      event.preventDefault();
      this.keys.add('f');
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      block.addEventListener(type, () => this.keys.delete('f'));
    }
    abilities.appendChild(block);
  }

  bindInput() {
    this.onKeyDown = event => {
      const key = event.key.toLowerCase();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) event.preventDefault();
      this.keys.add(key);
      if (event.repeat || this.finished) return;
      if (key === 'j') this.basic(this.player);
      if (key === ' ') this.jump(this.player);
      if (key === 'q') this.dodge(this.player);
      if (key === '1' || key === '2' || key === '3' || key === '4') this.cast(this.player, Number(key) - 1);
    };
    this.onKeyUp = event => this.keys.delete(event.key.toLowerCase());
    this.onPointerDown = event => {
      if (event.button === 0 && event.target === this.renderer.domElement) this.basic(this.player);
    };
    this.onBlur = () => this.keys.clear();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
  }

  resize() {
    if (!this.renderer || !this.world) return;
    const width = Math.max(1, this.world.clientWidth);
    const height = Math.max(1, this.world.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  directionTo(fighter, target = fighter.opponent) {
    const direction = target.position.clone().sub(fighter.position);
    direction.y = 0;
    return direction.lengthSq() > 0 ? direction.normalize() : new THREE.Vector3(0, 0, 1);
  }

  distanceTo(fighter, target = fighter.opponent) {
    const dx = fighter.position.x - target.position.x;
    const dz = fighter.position.z - target.position.z;
    return Math.hypot(dx, dz);
  }

  inReach(fighter, radius, vertical = 1.8) {
    return this.distanceTo(fighter) < radius && Math.abs(fighter.position.y - fighter.opponent.position.y) < vertical;
  }

  damageAmount(fighter, amount) {
    let multiplier = fighter.isPlayer ? 1 : 0.55;
    if (fighter.buffTimer > 0) multiplier *= 1.5;
    if (fighter.counterTimer > 0) multiplier *= 1.3;
    if (fighter.zoneTimer > 0) multiplier *= 1.25;
    return amount * multiplier;
  }

  hurt(target, amount, knock = new THREE.Vector3(), stun = 0, attacker = null) {
    if (target.dead || this.finished) return;
    if (target.dodgeTimer > 0) {
      target.dodgeCooldown = 0;
      target.counterTimer = 2;
      if (target.isPlayer) this.say('PERFECT DODGE!');
      return;
    }
    if (target.data.barrier && target.barrierCooldown <= 0 && !target.blocking) {
      target.barrierCooldown = 10;
      this.burst(target.position.clone().add(new THREE.Vector3(0, 1.4, 0)), 2.5, 0x48dfff);
      if (target.isPlayer) this.say('BARRIER!');
      return;
    }
    if (target.blocking) {
      if (target.blockTimer <= PARRY_WINDOW) {
        this.burst(target.position.clone().add(new THREE.Vector3(0, 1.4, 0)), 2.2, 0xffffff);
        target.counterTimer = 2.5;
        if (target.isPlayer) this.say('PARRY!');
        if (attacker && this.distanceTo(target, attacker) < 5) {
          attacker.stun = Math.max(attacker.stun, 0.9);
          attacker.velocity.add(this.directionTo(target, attacker).multiplyScalar(6));
        }
        return;
      }
      target.guard -= amount * 0.35;
      amount *= 0.2;
      knock.multiplyScalar(0.3);
      stun = 0;
      if (target.guard <= 0) {
        target.guard = 0;
        target.blocking = false;
        target.wantBlock = false;
        target.stun = Math.max(target.stun, 1.2);
        if (target.isPlayer) this.say('GUARD BROKEN!');
      }
      this.burst(target.position.clone().add(new THREE.Vector3(0, 1.3, 0)), 1.1, 0x49bfff);
    }
    target.hp = Math.max(0, target.hp - amount);
    target.velocity.add(new THREE.Vector3(knock.x, 0, knock.z));
    target.stun = Math.max(target.stun, stun);
    target.flashTimer = 0.12;
    if (target.hp <= 0) {
      target.dead = true;
      target.blocking = false;
      target.root.rotation.x = -Math.PI / 2;
      target.position.y = 0.35;
      this.finishMatch(target);
    }
  }

  basic(fighter) {
    if (fighter.dead || fighter.stun > 0 || fighter.blocking || fighter.basicCooldown > 0 || this.finished) return;
    fighter.basicCooldown = fighter.data.basicRate * (fighter.zoneTimer > 0 ? 0.75 : 1);
    const direction = this.directionTo(fighter);
    fighter.velocity.add(direction.clone().multiplyScalar(2.5));
    if (fighter.isPlayer) this.say(fighter.data.spark && this.sparkWindow(fighter) ? 'SPARK STRIKE!' : 'STRIKE');
    if (this.inReach(fighter, 2.7)) {
      const spark = this.sparkWindow(fighter) || (!fighter.isPlayer && fighter.data.spark && Math.random() < 0.2);
      const damage = fighter.data.basic * (spark ? 3.5 : 1);
      this.hurt(fighter.opponent, this.damageAmount(fighter, damage), direction.multiplyScalar(spark ? 14 : 5), spark ? 0.6 : 0.25, fighter);
      fighter.combo += 1;
      fighter.comboTimer = 2.5;
      fighter.lastHitTime = fighter.clock;
      if (spark) {
        fighter.zoneTimer = 10;
        this.burst(fighter.opponent.position.clone().add(new THREE.Vector3(0, 1.4, 0)), 3, 0xff3b52);
      }
    }
  }

  sparkWindow(fighter) {
    if (!fighter.data.spark) return false;
    const gap = fighter.clock - fighter.lastHitTime;
    return fighter.zoneTimer > 0 ? gap >= 0.4 && gap <= 0.7 : gap >= 0.45 && gap <= 0.62;
  }

  jump(fighter) {
    if (fighter.dead || this.finished || fighter.stun > 0 || fighter.blocking || !fighter.grounded) return;
    fighter.verticalVelocity = 11;
    fighter.grounded = false;
  }

  dodge(fighter) {
    if (fighter.dead || this.finished || fighter.stun > 0 || fighter.dodgeCooldown > 0) return;
    const toward = this.directionTo(fighter);
    let direction;
    if (fighter.isPlayer) {
      direction = new THREE.Vector3(
        Number(this.keys.has('d')) - Number(this.keys.has('a')),
        0,
        Number(this.keys.has('s')) - Number(this.keys.has('w'))
      );
    }
    if (!direction || direction.lengthSq() === 0) direction = toward.clone().negate();
    direction.normalize();
    fighter.velocity.copy(direction.multiplyScalar(24));
    fighter.dodgeTimer = 0.3;
    fighter.dodgeCooldown = DODGE_COOLDOWN;
    fighter.blocking = false;
    this.burst(fighter.position.clone().add(new THREE.Vector3(0, 1.3, 0)), 1.2, fighter.data.color);
  }

  cast(fighter, index) {
    if (fighter.dead || this.finished || fighter.stun > 0 || fighter.blocking || fighter.cooldowns[index] > 0) return;
    const skill = fighter.data.skills[index];
    if (!skill) return;
    fighter.cooldowns[index] = skill.cd;
    if (fighter.isPlayer) this.say(skill.name);
    const direction = this.directionTo(fighter);
    switch (skill.kind) {
      case 'projectile':
        this.spawnProjectile(fighter, direction, skill);
        break;
      case 'fusion':
        fighter.fusionSkill = skill;
        fighter.fusionTimer = 0.65;
        fighter.stun = Math.max(fighter.stun, 0.6);
        this.burst(fighter.position.clone().add(new THREE.Vector3(0, 1.6, 0)), 1.8, 0xff434b);
        this.burst(fighter.position.clone().add(new THREE.Vector3(0, 1.6, 0)), 1.8, 0x43baff);
        break;
      case 'barrage':
        for (const angle of [-24, -12, 0, 12, 24]) {
          const radians = THREE.MathUtils.degToRad(angle);
          const rotated = new THREE.Vector3(
            direction.x * Math.cos(radians) + direction.z * Math.sin(radians),
            0,
            -direction.x * Math.sin(radians) + direction.z * Math.cos(radians)
          );
          this.spawnProjectile(fighter, rotated, skill);
        }
        break;
      case 'blink':
        fighter.position.set(
          fighter.opponent.position.x + direction.x * 1.8,
          fighter.position.y,
          fighter.opponent.position.z + direction.z * 1.8
        );
        this.hurt(fighter.opponent, this.damageAmount(fighter, skill.damage), direction.multiplyScalar(6), 0.4, fighter);
        this.burst(fighter.position.clone().add(new THREE.Vector3(0, 1, 0)), 2.5, skill.color);
        break;
      case 'slam':
        this.burst(fighter.position.clone().add(new THREE.Vector3(0, 0.2, 0)), skill.radius, skill.color);
        if (this.distanceTo(fighter) < skill.radius && fighter.opponent.position.y < 1) {
          this.hurt(fighter.opponent, this.damageAmount(fighter, skill.damage), direction.multiplyScalar(skill.knock), skill.stun, fighter);
        }
        break;
      case 'dash':
        fighter.velocity.copy(direction.multiplyScalar(skill.speed));
        fighter.dashTimer = 0.35;
        fighter.dashDamage = skill.damage;
        fighter.dashHit = false;
        break;
      case 'crit':
        fighter.velocity.add(direction.clone().multiplyScalar(10));
        if (this.inReach(fighter, 4.5, 2.2)) {
          this.hurt(fighter.opponent, this.damageAmount(fighter, skill.damage + fighter.combo * skill.bonus), direction.multiplyScalar(14), 0.6, fighter);
          fighter.combo = 0;
          this.burst(fighter.opponent.position.clone().add(new THREE.Vector3(0, 1.4, 0)), 2.5, 0xffffff);
        }
        break;
      case 'flurry':
        fighter.flurryTimer = 0;
        fighter.flurryHits = skill.hits;
        fighter.flurrySkill = skill;
        break;
      case 'gamble':
        if (Math.random() < 0.12 + 0.12 * fighter.pity) {
          fighter.pity = 0;
          fighter.buffTimer = 12;
          fighter.stun = 0;
          if (fighter.isPlayer) this.say('JACKPOT! DAMAGE UP + REGEN');
          this.burst(fighter.position.clone().add(new THREE.Vector3(0, 1, 0)), 3, skill.color);
        } else {
          fighter.pity += 1;
          fighter.hp = Math.min(fighter.maxHp, fighter.hp + fighter.maxHp * 0.05);
          if (fighter.isPlayer) this.say('NO LUCK — SMALL HEAL');
        }
        break;
      default:
        break;
    }
  }

  spawnProjectile(owner, direction, skill) {
    const material = new THREE.MeshStandardMaterial({
      color: skill.color, emissive: skill.color, emissiveIntensity: 0.8, roughness: 0.25
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(skill.size / 2, 16, 12), material);
    mesh.position.copy(owner.position).add(new THREE.Vector3(0, 1.5, 0)).add(direction.clone().multiplyScalar(1.2));
    this.scene.add(mesh);
    this.projectiles.push({ mesh, owner, direction: direction.clone(), skill, ttl: 3 });
  }

  burst(position, radius, color, duration = 0.35) {
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, wireframe: true });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), material);
    mesh.position.copy(position);
    this.scene.add(mesh);
    this.effects.push({ mesh, material, radius, duration, age: 0 });
  }

  control(fighter, dt) {
    const direction = this.directionTo(fighter);
    let movement = new THREE.Vector3();
    if (fighter.isPlayer) {
      movement.set(
        Number(this.keys.has('d')) - Number(this.keys.has('a')),
        0,
        Number(this.keys.has('s')) - Number(this.keys.has('w'))
      );
      fighter.wantBlock = this.keys.has('f');
    } else {
      const distance = this.distanceTo(fighter);
      fighter.wantBlock = fighter.blockAiTimer > 0;
      fighter.blockAiTimer = Math.max(0, (fighter.blockAiTimer || 0) - dt);
      if (!fighter.wantBlock && distance < 3.2 && fighter.opponent.basicCooldown > 0.2 && Math.random() < 0.025) {
        fighter.blockAiTimer = 0.6;
        fighter.wantBlock = true;
      }
      if (distance > 2.5) movement.copy(direction);
      else if (Math.random() < 0.008) movement.set(direction.z, 0, -direction.x);
      if (!fighter.wantBlock && distance < 2.7 && fighter.basicCooldown <= 0) this.basic(fighter);
      this.cpuThink -= dt;
      if (this.cpuThink <= 0) {
        this.cpuThink = 1.2 + Math.random() * 1.1;
        const ready = fighter.cooldowns.map((cooldown, index) => cooldown <= 0 ? index : -1).filter(index => index >= 0);
        if (ready.length && Math.random() < 0.5) this.cast(fighter, ready[Math.floor(Math.random() * ready.length)]);
      }
      if (distance < 6 && fighter.grounded && Math.random() < 0.003) this.jump(fighter);
    }
    if (movement.lengthSq() > 1) movement.normalize();
    if (movement.lengthSq() > 0) {
      fighter.moving = true;
      fighter.position.add(movement.multiplyScalar(fighter.data.move * (fighter.blocking ? 0.35 : 1) * dt));
    }
  }

  updateFighter(fighter, dt) {
    fighter.cooldowns = fighter.cooldowns.map(value => Math.max(0, value - dt));
    for (const key of ['stun', 'dodgeTimer', 'dodgeCooldown', 'counterTimer', 'barrierCooldown', 'flashTimer', 'basicCooldown', 'comboTimer', 'buffTimer', 'zoneTimer', 'dashTimer']) {
      fighter[key] = Math.max(0, fighter[key] - dt);
    }
    fighter.clock += dt;
    if (fighter.flurryHits > 0) {
      fighter.flurryTimer -= dt;
      if (fighter.flurryTimer <= 0) {
        const skill = fighter.flurrySkill;
        const direction = this.directionTo(fighter);
        fighter.velocity.add(direction.clone().multiplyScalar(4));
        if (this.inReach(fighter, 3.4)) {
          this.hurt(fighter.opponent, this.damageAmount(fighter, skill.damage / skill.hits),
            direction.multiplyScalar(3), 0.2, fighter);
          this.burst(fighter.opponent.position.clone().add(new THREE.Vector3(0, 1.4, 0)), 1, skill.color, 0.16);
        }
        fighter.flurryHits -= 1;
        fighter.flurryTimer = 0.12;
      }
    }
    if (fighter.fusionTimer > 0) {
      fighter.fusionTimer -= dt;
      if (fighter.fusionTimer <= 0 && fighter.fusionSkill && !fighter.dead) {
        this.spawnProjectile(fighter, this.directionTo(fighter), fighter.fusionSkill);
        fighter.fusionSkill = null;
      }
    }
    if (fighter.comboTimer <= 0) fighter.combo = 0;
    if (fighter.buffTimer > 0) fighter.hp = Math.min(fighter.maxHp, fighter.hp + fighter.maxHp * 0.03 * dt);
    fighter.moving = false;

    if (!fighter.dead && !this.finished) {
      const facing = this.directionTo(fighter);
      fighter.root.rotation.y = Math.atan2(facing.x, facing.z);
      if (fighter.stun <= 0 && (fighter.isPlayer || this.roundStart <= 0)) this.control(fighter, dt);
      const canBlock = fighter.stun <= 0 && fighter.dashTimer <= 0 &&
        ((fighter.blocking && fighter.guard > 0) || fighter.guard > 15);
      fighter.blocking = fighter.wantBlock && canBlock;
      if (fighter.blocking) fighter.blockTimer += dt;
      else fighter.blockTimer = 0;
      if (fighter.dashTimer > 0 && !fighter.dashHit && this.inReach(fighter, 2.2)) {
        fighter.dashHit = true;
        this.hurt(fighter.opponent, this.damageAmount(fighter, fighter.dashDamage), facing.multiplyScalar(10), 0.5, fighter);
      }
    } else {
      fighter.blocking = false;
    }

    if (!fighter.blocking && !fighter.dead) fighter.guard = Math.min(MAX_GUARD, fighter.guard + 20 * dt);
    fighter.shield.visible = fighter.blocking;
    fighter.shield.material.color.setHex(fighter.blockTimer <= PARRY_WINDOW ? 0xffffff : 0x42bfff);
    fighter.velocity.y = 0;
    fighter.position.add(fighter.velocity.clone().multiplyScalar(dt));
    fighter.velocity.multiplyScalar(Math.max(0, 1 - 5 * dt));
    const radius = Math.hypot(fighter.position.x, fighter.position.z);
    if (radius > ARENA_RADIUS) {
      fighter.position.x *= ARENA_RADIUS / radius;
      fighter.position.z *= ARENA_RADIUS / radius;
    }

    if (!fighter.dead) {
      fighter.verticalVelocity -= 26 * dt;
      fighter.position.y += fighter.verticalVelocity * dt;
      if (fighter.position.y <= 0) {
        fighter.position.y = 0;
        fighter.verticalVelocity = 0;
        fighter.grounded = true;
      } else {
        fighter.grounded = false;
      }
      fighter.walkTime += dt * 10;
      const swing = fighter.moving && fighter.grounded ? Math.sin(fighter.walkTime) * 0.55 : 0;
      fighter.legs[0].rotation.x = swing;
      fighter.legs[1].rotation.x = -swing;
      fighter.arms[0].rotation.x = fighter.blocking ? -1.2 : -swing;
      fighter.arms[1].rotation.x = fighter.blocking ? -1.35 : swing;
      for (const part of fighter.parts) {
        part.material.emissive?.setHex(fighter.flashTimer > 0 ? 0xffffff : 0x000000);
      }
    }
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const projectile = this.projectiles[i];
      projectile.ttl -= dt;
      projectile.mesh.position.add(projectile.direction.clone().multiplyScalar(projectile.skill.speed * dt));
      const target = projectile.owner.opponent;
      const targetPosition = target.position.clone().add(new THREE.Vector3(0, 1.4, 0));
      if (!target.dead && projectile.mesh.position.distanceTo(targetPosition) < 1.2 + projectile.skill.size / 2) {
        this.hurt(target, this.damageAmount(projectile.owner, projectile.skill.damage),
          projectile.direction.clone().multiplyScalar(projectile.skill.knock),
          projectile.skill.stun, projectile.owner);
        this.burst(projectile.mesh.position, 1.7, projectile.skill.color, 0.22);
        projectile.ttl = 0;
      }
      if (projectile.ttl <= 0) {
        this.scene.remove(projectile.mesh);
        projectile.mesh.geometry.dispose();
        projectile.mesh.material.dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }

  updateEffects(dt) {
    for (let i = this.effects.length - 1; i >= 0; i -= 1) {
      const effect = this.effects[i];
      effect.age += dt;
      const progress = Math.min(1, effect.age / effect.duration);
      effect.mesh.scale.setScalar(1 + effect.radius * progress);
      effect.material.opacity = 0.55 * (1 - progress);
      if (progress >= 1) {
        this.scene.remove(effect.mesh);
        effect.mesh.geometry.dispose();
        effect.material.dispose();
        this.effects.splice(i, 1);
      }
    }
  }

  updateHud() {
    for (const [prefix, fighter] of [['player', this.player], ['enemy', this.enemy]]) {
      const fraction = fighter.hp / fighter.maxHp;
      $(`#${prefix}-hp`, this.screen).style.width = `${fraction * 100}%`;
      $(`#${prefix}-hp`, this.screen).style.backgroundColor = fraction > 0.6 ? '#46df7a' : fraction > 0.3 ? '#f2c84b' : '#f35465';
      $(`#${prefix}-hp-text`, this.screen).textContent = `${Math.ceil(fighter.hp)} / ${fighter.maxHp}`;
      $(`#${prefix}-guard`, this.screen).style.width = `${fighter.guard}%`;
    }
    $('#enemy-name', this.screen).textContent = `${this.enemy.name} · CPU`;
    this.player.cooldownElements.forEach((button, index) => {
      const cooldown = this.player.cooldowns[index];
      $('small', button).textContent = cooldown > 0 ? `${cooldown.toFixed(1)}s` : 'READY';
      button.disabled = cooldown > 0 || this.finished;
      button.classList.toggle('cooling', cooldown > 0);
    });
    const dodge = this.player.dodgeElement;
    $('small', dodge).textContent = this.player.dodgeCooldown > 0 ? `${this.player.dodgeCooldown.toFixed(1)}s` : 'READY';
    dodge.disabled = this.player.dodgeCooldown > 0 || this.finished;
    const status = [];
    if (this.player.combo) status.push(`COMBO ×${this.player.combo}`);
    if (this.player.buffTimer > 0) status.push('DAMAGE BUFF');
    if (this.player.counterTimer > 0) status.push('COUNTER +30%');
    if (this.sparkWindow(this.player)) status.push('SPARK NOW!');
    if (this.player.data.barrier) status.push(this.player.barrierCooldown > 0 ? `BARRIER ${this.player.barrierCooldown.toFixed(0)}s` : 'BARRIER READY');
    $('#game-status', this.screen).textContent = status.join('  ·  ');
  }

  say(message) {
    const element = $('#fight-message', this.screen);
    element.textContent = message;
    element.classList.remove('fade');
    clearTimeout(this.messageTimeout);
    this.messageTimeout = setTimeout(() => element.classList.add('fade'), 850);
  }

  finishMatch(loser) {
    if (this.finished) return;
    this.finished = true;
    this.player.wantBlock = false;
    this.enemy.wantBlock = false;
    this.say(loser.isPlayer ? 'YOU LOSE — TRY AGAIN?' : 'YOU WIN!');
  }

  loop() {
    if (this.ended) return;
    this.animationFrame = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.roundStart > 0) {
      this.roundStart = Math.max(0, this.roundStart - dt);
      if (this.roundStart === 0) this.say('FIGHT!');
    }
    this.updateFighter(this.player, dt);
    this.updateFighter(this.enemy, dt);
    this.updateProjectiles(dt);
    this.updateEffects(dt);
    const midpoint = this.player.position.clone().add(this.enemy.position).multiplyScalar(0.5);
    const cameraTarget = new THREE.Vector3(midpoint.x * 0.35, 10.5, 23 + midpoint.z * 0.2);
    this.camera.position.lerp(cameraTarget, Math.min(1, dt * 2.5));
    this.camera.lookAt(midpoint.x, 1, midpoint.z);
    this.renderer.render(this.scene, this.camera);
    this.updateHud();
  }

  exit() {
    if (this.ended) return;
    this.ended = true;
    cancelAnimationFrame(this.animationFrame);
    clearTimeout(this.messageTimeout);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.resizeObserver.disconnect();
    this.renderer.dispose();
    this.onExit();
  }
}

export function startSoloFight(character, onExit) {
  return new SoloFight(document.querySelector('#game-screen'), character, onExit);
}

const MULTIPLAYER_COLORS = {
  'void-mage': 0x1679bd,
  brawler: 0xe87b2d,
  gambler: 0x2abe72,
  'training-dummy': 0x85745f
};

class MultiplayerFight {
  constructor(socket, payload, character, onExit) {
    this.socket = socket;
    this.payload = payload;
    this.character = character;
    this.onExit = onExit;
    this.screen = document.querySelector('#game-screen');
    this.keys = new Set();
    this.players = new Map();
    this.selfId = socket.id;
    this.ended = false;
    this.finished = false;
    this.lastAttack = false;
    this.lastInput = 0;
    this.setUpScreen();
    this.setUpScene();
    this.bindInput();
    payload.players.forEach(player => this.upsertPlayer(player));
    this.onState = state => this.updateState(state);
    this.socket.on('match:state', this.onState);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.screen);
    this.resize();
    this.loop = this.loop.bind(this);
    this.animationFrame = requestAnimationFrame(this.loop);
  }

  setUpScreen() {
    const trainingMode = this.payload.players.some(player => player.isDummy);
    this.screen.innerHTML = `
      <div class="game-world" id="game-world"></div>
      <div class="game-topbar">
        <button class="game-exit" id="exit-game" type="button">EXIT MATCH</button>
        <div class="game-brand">SORCERER <b>SHOWDOWN</b><small>${trainingMode ? 'TRAINING MODE · DUMMY' : 'LIVE ARENA · 10 PLAYER CAPACITY'}</small></div>
        <div class="game-live"><i></i> LIVE</div>
      </div>
      <div class="fight-message" id="fight-message">FIGHT!</div>
      <div class="game-bottom">
        <div class="game-status" id="game-status"></div>
        <div class="game-abilities">
          <button class="ability-button" id="network-basic" type="button"><span class="ability-key">J</span><b>Basic Attack</b><small>READY</small></button>
          <button class="ability-button" id="network-skill" type="button"><span class="ability-key">1</span><b>Skill</b><small>READY</small></button>
        </div>
        <div class="game-controls">WASD MOVE <span>J / CLICK ATTACK</span> <span>1–4 SKILLS</span></div>
      </div>`;
    this.world = $('#game-world', this.screen);
    $('#exit-game', this.screen).addEventListener('click', () => this.exit());
  }

  setUpScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x080d18);
    this.scene.fog = new THREE.Fog(0x080d18, 30, 65);
    this.camera = new THREE.PerspectiveCamera(43, 1, 0.1, 100);
    this.camera.position.set(0, 11, 24);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.world.appendChild(this.renderer.domElement);

    this.scene.add(new THREE.HemisphereLight(0xb6d5ff, 0x1b1827, 2.2));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.6);
    keyLight.position.set(-7, 14, 8);
    this.scene.add(keyLight);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(21, 64),
      new THREE.MeshStandardMaterial({ color: 0x263344, roughness: 0.86, metalness: 0.1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.1;
    this.scene.add(ground);

    const grid = new THREE.GridHelper(34, 34, 0x52728a, 0x35485c);
    grid.position.y = -0.02;
    this.scene.add(grid);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(17, 0.12, 8, 64),
      new THREE.MeshStandardMaterial({ color: 0x55caff, emissive: 0x168ac4, emissiveIntensity: 1 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.02;
    this.scene.add(ring);

    for (let index = 0; index < 8; index += 1) {
      const angle = index / 8 * Math.PI * 2;
      const building = new THREE.Mesh(
        new THREE.BoxGeometry(5, 4 + (index % 3) * 2, 5),
        new THREE.MeshStandardMaterial({ color: 0x28394b, roughness: 0.78 })
      );
      building.position.set(Math.cos(angle) * 23, building.geometry.parameters.height / 2 - 0.1, Math.sin(angle) * 23);
      this.scene.add(building);
    }
  }

  upsertPlayer(player) {
    let fighter = this.players.get(player.id);
    if (!fighter) {
      const color = MULTIPLAYER_COLORS[player.fighter] || 0x1679bd;
      const root = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 1.18, 0.56),
        new THREE.MeshStandardMaterial({ color, roughness: 0.56, metalness: 0.12 })
      );
      body.position.y = 1.38;
      root.add(body);
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.7, 0.68),
        new THREE.MeshStandardMaterial({ color: 0xe7c99e, roughness: 0.78 })
      );
      head.position.y = 2.28;
      root.add(head);
      const marker = new THREE.Mesh(
        new THREE.RingGeometry(0.9, 1.05, 24),
        new THREE.MeshBasicMaterial({
          color: player.isDummy ? 0xffc857 : player.id === this.selfId ? 0x74dcff : 0xffffff,
          side: THREE.DoubleSide
        })
      );
      marker.rotation.x = -Math.PI / 2;
      marker.position.y = 0.02;
      root.add(marker);
      if (player.isDummy) {
        const target = new THREE.Mesh(
          new THREE.RingGeometry(0.12, 0.25, 16),
          new THREE.MeshBasicMaterial({ color: 0xff5d4f, side: THREE.DoubleSide })
        );
        target.position.set(0, 1.48, 0.3);
        root.add(target);
      }
      this.scene.add(root);
      fighter = { root, body, head, state: player };
      this.players.set(player.id, fighter);
    }
    fighter.state = player;
  }

  updateState(state) {
    const ids = new Set(state.players.map(player => player.id));
    for (const [id, fighter] of this.players) {
      if (!ids.has(id)) {
        this.scene.remove(fighter.root);
        this.players.delete(id);
      }
    }
    state.players.forEach(player => this.upsertPlayer(player));
    const alive = state.players.filter(player => !player.dead).length;
    const self = state.players.find(player => player.id === this.selfId);
    const status = [];
    if (self) status.push(`${self.name} · ${Math.max(0, self.hp)} / ${self.maxHp} HP`);
    const dummy = state.players.find(player => player.isDummy);
    if (dummy) status.push(`DUMMY · ${Math.max(0, dummy.hp)} / ${dummy.maxHp} HP`);
    status.push(`${alive}/${state.players.length} ALIVE`);
    $('#game-status', this.screen).textContent = status.join('  ·  ');

    if (self?.dead && !this.finished) {
      this.finished = true;
      $('#fight-message', this.screen).textContent = 'YOU WERE ELIMINATED';
      $('#fight-message', this.screen).classList.remove('fade');
    } else if (alive === 1 && self && !self.dead && !this.finished) {
      this.finished = true;
      $('#fight-message', this.screen).textContent = 'VICTORY!';
      $('#fight-message', this.screen).classList.remove('fade');
    }
  }

  bindInput() {
    this.onKeyDown = event => {
      const key = event.key.toLowerCase();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) event.preventDefault();
      this.keys.add(key);
      if (event.repeat || this.finished) return;
      if (key === 'j') this.lastAttack = true;
      if (/^[1-4]$/.test(key)) this.networkSkill = Number(key) - 1;
    };
    this.onKeyUp = event => this.keys.delete(event.key.toLowerCase());
    this.onBlur = () => this.keys.clear();
    this.onPointerDown = event => {
      if (event.button === 0 && event.target === this.renderer.domElement) this.lastAttack = true;
    };
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    $('#network-basic', this.screen).addEventListener('click', () => { this.lastAttack = true; });
    $('#network-skill', this.screen).addEventListener('click', () => { this.networkSkill = 0; });
  }

  resize() {
    if (!this.renderer || !this.world) return;
    const width = Math.max(1, this.world.clientWidth);
    const height = Math.max(1, this.world.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  loop() {
    if (this.ended) return;
    this.animationFrame = requestAnimationFrame(this.loop);

    const x = Number(this.keys.has('d')) - Number(this.keys.has('a'));
    const z = Number(this.keys.has('s')) - Number(this.keys.has('w'));
    const now = performance.now();
    if (now - this.lastInput > 50) {
      this.socket.emit('match:input', {
        x,
        z,
        attack: this.lastAttack,
        skill: this.networkSkill ?? null
      });
      this.lastAttack = false;
      this.networkSkill = null;
      this.lastInput = now;
    }

    for (const fighter of this.players.values()) {
      const state = fighter.state;
      fighter.root.position.set(state.x, state.dead ? 0.35 : 0, state.z);
      fighter.root.rotation.y = state.angle || 0;
      fighter.root.rotation.x = state.dead ? -Math.PI / 2 : 0;
      fighter.body.material.opacity = state.dead ? 0.35 : 1;
      fighter.body.material.transparent = state.dead;
    }

    const midpoint = this.players.get(this.selfId)?.root.position.clone() || new THREE.Vector3();
    this.camera.position.lerp(new THREE.Vector3(midpoint.x * 0.35, 11, 24 + midpoint.z * 0.2), 0.08);
    this.camera.lookAt(midpoint.x, 1, midpoint.z);
    this.renderer.render(this.scene, this.camera);
  }

  exit() {
    if (this.ended) return;
    this.ended = true;
    cancelAnimationFrame(this.animationFrame);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.socket.off('match:state', this.onState);
    this.resizeObserver.disconnect();
    this.renderer.dispose();
    this.onExit();
  }
}

export function startMultiplayerFight(socket, payload, character, onExit) {
  return new MultiplayerFight(socket, payload, character, onExit);
}
