import * as THREE from 'three';

const ARENA_RADIUS = 54;
const MAP_SCALE = ARENA_RADIUS / 17;
const MAX_GUARD = 100;
const PARRY_WINDOW = 0.22;
const BLACK_FLASH_CHAIN_DELAY = 0.24;
const BLACK_FLASH_CHAIN_WINDOW = 0.85;
const BLACK_FLASH_CHAIN_DAMAGE = [60, 85, 115, 200];
const BLACK_FLASH_FRONT_DAMAGE = 130;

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

function avoidCameraObstruction(focus, desired, blockers, raycaster) {
  const direction = desired.clone().sub(focus);
  const distance = direction.length();
  if (!distance || !blockers.length) return desired;

  direction.normalize();
  raycaster.set(focus, direction);
  const obstruction = raycaster.intersectObjects(blockers, false)[0];
  return obstruction && obstruction.distance < distance
    ? obstruction.point.clone().addScaledVector(direction, -0.75)
    : desired;
}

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
    this.ended = false;
    this.shiftLock = false;
    this.cameraYaw = 0;
    this.cameraPitch = 0.35;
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
        <div class="game-top-left">
          <button class="game-exit" id="exit-game" type="button">EXIT MATCH</button>
          <button class="game-lock-toggle" id="shift-lock-toggle" type="button" aria-pressed="false">SHIFT OFF</button>
        </div>
        <div class="game-brand">SORCERER <b>SHOWDOWN</b><small>SOLO ARENA · VS CPU</small></div>
        <div class="game-live"><i></i> FIGHT</div>
      </div>
      <div class="fight-health">
        <div class="health-card player-health">
          <div class="health-label"><span id="player-name"></span><b id="player-hp-text"></b></div>
          <div class="health-track"><i id="player-hp"></i></div>
          <div class="game-meters">
            <div class="game-meter"><span>EVASIVE</span><b id="solo-evasive-charge"></b></div>
            <div class="meter-track evasive-meter"><i id="solo-evasive-meter"></i></div>
            <div class="game-meter"><span>ULT · G</span><b id="solo-ultimate-value"></b></div>
            <div class="meter-track ultimate-meter"><i id="solo-ultimate-meter"></i></div>
          </div>
        </div>
      </div>
      <div class="fight-message" id="fight-message">FIGHT!</div>
      <div class="game-bottom">
        <div class="game-abilities" id="game-abilities"></div>
      </div>`;
    this.world = $('#game-world', this.screen);
    $('#exit-game', this.screen).addEventListener('click', () => this.exit());
    $('#player-name', this.screen).textContent = `${this.character} · YOU`;
  }

  setUpScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x080d18);
    this.scene.fog = new THREE.Fog(0x080d18, ARENA_RADIUS * 1.1, ARENA_RADIUS * 3);
    this.camera = new THREE.PerspectiveCamera(43, 1, 0.1, ARENA_RADIUS * 6);
    this.camera.position.set(0, 11, 24);
    this.cameraBlockers = [];
    this.cameraRaycaster = new THREE.Raycaster();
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
      new THREE.PlaneGeometry(64 * MAP_SCALE, 64 * MAP_SCALE),
      groundMaterial
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.22;
    this.scene.add(floor);
    const road = new THREE.Mesh(
      new THREE.RingGeometry(ARENA_RADIUS + 2.2 * MAP_SCALE, 27 * MAP_SCALE, 64),
      roadMaterial
    );
    road.rotation.x = -Math.PI / 2;
    road.position.y = -0.12;
    this.scene.add(road);
    addDisc(ARENA_RADIUS + 2.25 * MAP_SCALE, plazaMaterial, -0.09);

    const plazaGrid = new THREE.GridHelper(ARENA_RADIUS * 2, Math.round(ARENA_RADIUS * 2), 0x52728a, 0x35485c);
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
      addBox(0.12 * MAP_SCALE, 0.015 * MAP_SCALE, 0.7 * MAP_SCALE, laneMaterial,
        [x * MAP_SCALE, -0.095, 23.7 * MAP_SCALE]);
      addBox(0.12 * MAP_SCALE, 0.015 * MAP_SCALE, 0.7 * MAP_SCALE, laneMaterial,
        [x * MAP_SCALE, -0.095, -23.7 * MAP_SCALE]);
    }

    const buildings = [
      { x: 0, z: -25, width: 15, depth: 10, height: 13, tint: 0x26394b },
      { x: 25, z: 0, width: 10, depth: 15, height: 16, tint: 0x332d42 },
      { x: 0, z: 25, width: 15, depth: 10, height: 11, tint: 0x3c3440 },
      { x: -25, z: 0, width: 10, depth: 15, height: 14, tint: 0x273c3e }
    ];
    buildings.forEach((building, index) => {
      building.x *= MAP_SCALE;
      building.z *= MAP_SCALE;
      building.width *= MAP_SCALE;
      building.depth *= MAP_SCALE;
      building.height *= MAP_SCALE;
      const facade = new THREE.MeshStandardMaterial({
        color: building.tint, roughness: 0.8, metalness: 0.08
      });
      const buildingShell = addBox(building.width, building.height, building.depth, facade,
        [building.x, building.height / 2 - 0.18 * MAP_SCALE, building.z]);
      this.cameraBlockers.push(buildingShell);
      addBox(building.width + 0.7 * MAP_SCALE, 0.38 * MAP_SCALE, building.depth + 0.7 * MAP_SCALE, trimMaterial,
        [building.x, building.height - 0.25 * MAP_SCALE, building.z]);

      const onZFace = building.z !== 0;
      const face = onZFace
        ? building.z + (building.z < 0 ? building.depth / 2 + 0.06 * MAP_SCALE : -building.depth / 2 - 0.06 * MAP_SCALE)
        : building.x + (building.x < 0 ? building.width / 2 + 0.06 * MAP_SCALE : -building.width / 2 - 0.06 * MAP_SCALE);
      const span = onZFace ? building.width : building.depth;
      const windowCount = Math.max(3, Math.floor(span / (2.3 * MAP_SCALE)));
      for (let level = 0, y = 2.1 * MAP_SCALE; y < building.height - MAP_SCALE; level += 1, y += 2.35 * MAP_SCALE) {
        for (let window = 0; window < windowCount; window += 1) {
          const offset = (window - (windowCount - 1) / 2) * 2.15 * MAP_SCALE;
          const material = windowMaterials[(window + level + index) % windowMaterials.length];
          if (onZFace) {
            addBox(1.25 * MAP_SCALE, 1.15 * MAP_SCALE, 0.11 * MAP_SCALE, material, [building.x + offset, y, face]);
          } else {
            addBox(0.11 * MAP_SCALE, 1.15 * MAP_SCALE, 1.25 * MAP_SCALE, material, [face, y, building.z + offset]);
          }
        }
      }
      const signColor = [0x4acbff, 0xffa05b, 0xb985ff, 0x6be3ae][index];
      const signMaterial = new THREE.MeshStandardMaterial({
        color: signColor, emissive: signColor, emissiveIntensity: 1.2
      });
      if (onZFace) {
        addBox(building.width * 0.55, 0.34 * MAP_SCALE, 0.22 * MAP_SCALE, signMaterial,
          [building.x, building.height - 1.5 * MAP_SCALE, face]);
      } else {
        addBox(0.22 * MAP_SCALE, 0.34 * MAP_SCALE, building.depth * 0.55, signMaterial,
          [face, building.height - 1.5 * MAP_SCALE, building.z]);
      }
    });

    const archMaterial = new THREE.MeshStandardMaterial({
      color: 0x55caff, emissive: 0x1678ba, emissiveIntensity: 1.1, metalness: 0.35
    });
    this.cameraBlockers.push(addBox(0.42 * MAP_SCALE, 4.1 * MAP_SCALE, 0.42 * MAP_SCALE, archMaterial,
      [-3.1 * MAP_SCALE, 2.05 * MAP_SCALE, -16.4 * MAP_SCALE]));
    this.cameraBlockers.push(addBox(0.42 * MAP_SCALE, 4.1 * MAP_SCALE, 0.42 * MAP_SCALE, archMaterial,
      [3.1 * MAP_SCALE, 2.05 * MAP_SCALE, -16.4 * MAP_SCALE]));
    this.cameraBlockers.push(addBox(6.6 * MAP_SCALE, 0.45 * MAP_SCALE, 0.55 * MAP_SCALE, archMaterial,
      [0, 4.1 * MAP_SCALE, -16.4 * MAP_SCALE]));

    const lampMaterial = new THREE.MeshStandardMaterial({
      color: 0xffc971, emissive: 0xca6e20, emissiveIntensity: 1.1
    });
    for (const [x, z] of [[-13, -13], [13, -13], [-13, 13], [13, 13]]) {
      addBox(0.18 * MAP_SCALE, 3.2 * MAP_SCALE, 0.18 * MAP_SCALE, trimMaterial,
        [x * MAP_SCALE, 1.6 * MAP_SCALE, z * MAP_SCALE]);
      addBox(0.85 * MAP_SCALE, 0.16 * MAP_SCALE, 0.22 * MAP_SCALE, lampMaterial,
        [x * MAP_SCALE, 3.25 * MAP_SCALE, z * MAP_SCALE]);
      addBox(2.2 * MAP_SCALE, 0.34 * MAP_SCALE, 0.8 * MAP_SCALE, wallMaterial,
        [(x + (x < 0 ? 1 : -1)) * MAP_SCALE, 0.18 * MAP_SCALE, z * MAP_SCALE]);
    }
    this.scene.updateMatrixWorld(true);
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
    const blackFlashOutline = new THREE.BoxHelper(root, 0xff1538);
    blackFlashOutline.visible = false;
    this.scene.add(blackFlashOutline);

    return {
      name, isPlayer, data, root, parts, arms, legs, shield, blackFlashOutline, position: root.position,
      spawnPosition: position.clone(),
      maxHp: data.hp, hp: data.hp, guard: MAX_GUARD, cooldowns: [0, 0, 0, 0],
      velocity: new THREE.Vector3(), verticalVelocity: 0, grounded: true,
      stun: 0, dodgeTimer: 0, blocking: false, blockTimer: 0,
      wantBlock: false, barrierCooldown: 0, counterTimer: 0, buffTimer: 0, zoneTimer: 0,
      flashTimer: 0, basicCooldown: 0, combo: 0, comboTimer: 0, lastHitTime: -99,
      blackFlashChain: 0, blackFlashChainTimer: 0, blackFlashNextIn: 0, blackFlashQueued: false,
      blackFlashVariantTimer: 0, blackFlashVariantReadyIn: 0, blackFlashVariantQueued: false,
      blackFlashOutlineTimer: 0,
      clock: 0, spark: false, pity: 0, dashTimer: 0, dashDamage: 0, dashHit: false,
      flurryTimer: 0, flurryHits: 0, fusionTimer: 0, fusionSkill: null,
      dashAttackCooldown: 0, dashAttackTimer: 0, dashAttackHit: false,
      dashAttackDirection: new THREE.Vector3(), evasiveCharges: 0, evasiveInputUsed: false,
      evasiveTimer: 0, evasiveDirection: new THREE.Vector3(), qWasDown: false,
      ultimateMeter: 0, ultimateTimer: 0, ultimateInvulnerableTimer: 0,
      ultimateType: null, ultimateTick: 0,
      moving: false, walkTime: 0, dead: false, respawnAt: 0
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
    const respawn = document.createElement('button');
    respawn.id = 'solo-respawn';
    respawn.type = 'button';
    respawn.className = 'game-respawn hidden';
    respawn.textContent = 'RESPAWN';
    respawn.addEventListener('click', () => {
      if (this.player.dead) this.respawnFighter(this.player);
    });
    abilities.appendChild(respawn);
  }

  bindInput() {
    this.onKeyDown = event => {
      const key = event.key.toLowerCase();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) event.preventDefault();
      if (key === 'shift') {
        event.preventDefault();
        if (!event.repeat) this.toggleShiftLock();
        return;
      }
      if (key === 'r') {
        if (this.player.dead) this.respawnFighter(this.player);
        return;
      }
      if (key === 'g') {
        if (!event.repeat) this.activateUltimate(this.player);
        return;
      }
      this.keys.add(key);
      if (event.repeat) return;
      if (key === 'j') this.basic(this.player);
      if (key === ' ') this.jump(this.player);
      if (key === '1' || key === '2' || key === '3' || key === '4') this.cast(this.player, Number(key) - 1);
    };
    this.onKeyUp = event => this.keys.delete(event.key.toLowerCase());
    this.onPointerDown = event => {
      if (event.button === 0 && event.target === this.renderer.domElement) this.basic(this.player);
    };
    this.onMouseMove = event => {
      if (this.shiftLock && document.pointerLockElement === this.renderer.domElement) {
        this.cameraYaw -= event.movementX * 0.0025;
        this.cameraPitch = clamp(this.cameraPitch + event.movementY * 0.002, 0.2, 1);
      }
    };
    this.onPointerLockChange = () => {
      if (document.pointerLockElement !== this.renderer.domElement && this.shiftLock) {
        this.shiftLock = false;
        this.updateShiftLockButton();
      }
    };
    this.onBlur = () => this.keys.clear();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    $('#shift-lock-toggle', this.screen).addEventListener('click', () => this.toggleShiftLock());
  }

  updateShiftLockButton() {
    const button = $('#shift-lock-toggle', this.screen);
    button.textContent = `SHIFT ${this.shiftLock ? 'ON' : 'OFF'}`;
    button.setAttribute('aria-pressed', String(this.shiftLock));
  }

  toggleShiftLock() {
    if (this.shiftLock) {
      this.shiftLock = false;
      this.updateShiftLockButton();
      if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
      return;
    }

    this.shiftLock = true;
    this.cameraYaw = this.player.root.rotation.y + Math.PI;
    this.updateShiftLockButton();
    if (typeof this.renderer.domElement.requestPointerLock !== 'function') {
      this.shiftLock = false;
      this.updateShiftLockButton();
      console.warn('Shift lock is unavailable in this browser.');
      return;
    }

    try {
      const request = this.renderer.domElement.requestPointerLock();
      if (request && typeof request.catch === 'function') {
        request.catch(error => {
          console.warn('Could not enable shift lock:', error);
          this.shiftLock = false;
          this.updateShiftLockButton();
        });
      }
    } catch (error) {
      console.warn('Could not enable shift lock:', error);
      this.shiftLock = false;
      this.updateShiftLockButton();
    }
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
    if (fighter.ultimateTimer > 0) multiplier *= fighter.ultimateType === 'void-mage' ? 1.5 : 1.3;
    return amount * multiplier;
  }

  hurt(target, amount, knock = new THREE.Vector3(), stun = 0, attacker = null, grantCharge = true) {
    if (target.dead || target.ultimateInvulnerableTimer > 0) return;
    if (target.dodgeTimer > 0) {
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
    const damage = Math.min(target.hp, amount);
    target.hp = Math.max(0, target.hp - damage);
    target.velocity.add(new THREE.Vector3(knock.x, 0, knock.z));
    target.stun = Math.max(target.stun, stun);
    target.flashTimer = 0.12;
    if (grantCharge && damage > 0) {
      if (attacker?.isPlayer) {
        attacker.evasiveCharges = 1;
        attacker.ultimateMeter = clamp(attacker.ultimateMeter + damage * 0.025, 0, 100);
      }
      if (target.isPlayer) {
        target.evasiveCharges = 1;
        target.ultimateMeter = clamp(target.ultimateMeter + damage * 0.0125, 0, 100);
      }
    }
    if (target.hp <= 0) {
      target.dead = true;
      target.blocking = false;
      target.wantBlock = false;
      target.root.rotation.x = -Math.PI / 2;
      target.position.y = 0.35;
      target.velocity.set(0, 0, 0);
      target.respawnAt = target.isPlayer ? 0 : performance.now() + 1800;
      this.say(target.isPlayer ? 'DOWNED · PRESS R TO RESPAWN' : 'CPU DOWN');
    }
  }

  respawnFighter(fighter) {
    if (!fighter.dead) return;
    fighter.dead = false;
    fighter.hp = fighter.maxHp;
    fighter.guard = MAX_GUARD;
    fighter.position.copy(fighter.spawnPosition);
    fighter.root.rotation.set(0, 0, 0);
    fighter.velocity.set(0, 0, 0);
    fighter.verticalVelocity = 0;
    fighter.grounded = true;
    fighter.stun = 0;
    fighter.dodgeTimer = 0;
    fighter.blocking = false;
    fighter.blockTimer = 0;
    fighter.wantBlock = false;
    fighter.barrierCooldown = 0;
    fighter.counterTimer = 0;
    fighter.buffTimer = 0;
    fighter.zoneTimer = 0;
    fighter.flashTimer = 0;
    fighter.basicCooldown = 0;
    fighter.combo = 0;
    fighter.comboTimer = 0;
    fighter.dashTimer = 0;
    fighter.dashHit = false;
    fighter.dashAttackTimer = 0;
    fighter.dashAttackHit = false;
    fighter.dashAttackCooldown = 0;
    fighter.evasiveTimer = 0;
    fighter.evasiveCharges = 0;
    fighter.evasiveDirection.set(0, 0, 0);
    fighter.qWasDown = false;
    fighter.evasiveInputUsed = false;
    fighter.ultimateMeter = 0;
    fighter.ultimateTimer = 0;
    fighter.ultimateInvulnerableTimer = 0;
    fighter.ultimateType = null;
    fighter.ultimateTick = 0;
    fighter.flurryTimer = 0;
    fighter.flurryHits = 0;
    fighter.fusionTimer = 0;
    fighter.fusionSkill = null;
    fighter.blackFlashChain = 0;
    fighter.blackFlashChainTimer = 0;
    fighter.blackFlashNextIn = 0;
    fighter.blackFlashQueued = false;
    fighter.blackFlashVariantTimer = 0;
    fighter.blackFlashVariantReadyIn = 0;
    fighter.blackFlashVariantQueued = false;
    fighter.blackFlashOutlineTimer = 0;
    fighter.blackFlashOutline.visible = false;
    fighter.cooldowns = [0, 0, 0, 0];
    fighter.respawnAt = 0;
    fighter.shield.visible = false;
    if (fighter.isPlayer) this.say('RESPAWNED');
  }

  basic(fighter) {
    if (fighter.dead || fighter.stun > 0 || fighter.blocking || fighter.basicCooldown > 0) return;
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
    if (fighter.dead || fighter.stun > 0 || fighter.blocking || !fighter.grounded) return;
    fighter.verticalVelocity = 11;
    fighter.grounded = false;
  }

  handleQInput(fighter) {
    const qDown = this.keys.has('q');
    const side = Number(this.keys.has('d')) - Number(this.keys.has('a'));
    if (!qDown) {
      fighter.qWasDown = false;
      fighter.evasiveInputUsed = false;
      return;
    }

    if (fighter.stun > 0) {
      if (side && !fighter.evasiveInputUsed) this.evasive(fighter, side);
    } else if (!fighter.qWasDown) {
      this.dashAttack(fighter);
    }
    fighter.qWasDown = true;
  }

  dashAttack(fighter) {
    if (fighter.dead || fighter.stun > 0 || fighter.blocking || fighter.dashAttackCooldown > 0) return;
    const direction = new THREE.Vector3(
      Number(this.keys.has('d')) - Number(this.keys.has('a')),
      0,
      Number(this.keys.has('s')) - Number(this.keys.has('w'))
    );
    if (this.shiftLock) {
      const cosine = Math.cos(this.cameraYaw);
      const sine = Math.sin(this.cameraYaw);
      direction.set(
        direction.x * cosine + direction.z * sine,
        0,
        -direction.x * sine + direction.z * cosine
      );
    }
    if (direction.lengthSq() === 0) direction.copy(this.directionTo(fighter));
    direction.normalize();
    fighter.dashAttackDirection.copy(direction);
    fighter.dashAttackTimer = 0.22;
    fighter.dashAttackCooldown = 0.9;
    fighter.dashAttackHit = false;
    if (fighter.isPlayer) this.say('DASH');
  }

  evasive(fighter, side) {
    if (fighter.dead || fighter.stun <= 0 || fighter.evasiveCharges < 1) return;
    const facing = fighter.isPlayer && this.shiftLock
      ? this.cameraYaw + Math.PI
      : fighter.root.rotation.y;
    fighter.evasiveDirection.set(Math.cos(facing) * side, 0, -Math.sin(facing) * side);
    fighter.evasiveCharges = 0;
    fighter.evasiveInputUsed = true;
    fighter.stun = 0;
    fighter.dodgeTimer = 0.24;
    fighter.evasiveTimer = 0.2;
    fighter.velocity.set(0, 0, 0);
    fighter.blocking = false;
    fighter.wantBlock = false;
    if (fighter.isPlayer) this.say('EVASIVE');
    this.burst(fighter.position.clone().add(new THREE.Vector3(0, 1.3, 0)), 1.2, fighter.data.color);
  }

  activateUltimate(fighter) {
    if (fighter.dead || fighter.ultimateMeter < 100) return;
    fighter.ultimateMeter = 0;
    fighter.ultimateTimer = 14;
    fighter.ultimateTick = 0;
    if (fighter.name === 'Void Mage') {
      fighter.ultimateType = 'void-mage';
      if (!fighter.opponent.dead) {
        fighter.opponent.stun = 14;
        fighter.opponent.blocking = false;
        fighter.opponent.wantBlock = false;
      }
      this.say('VOID DOMAIN · 14s');
    } else if (fighter.name === 'Brawler') {
      fighter.ultimateType = 'brawler';
      this.say('RIFT TEMPEST DOMAIN');
    } else {
      fighter.ultimateType = 'gambler';
      if (Math.random() < 0.3) {
        fighter.ultimateInvulnerableTimer = 60;
        fighter.buffTimer = 60;
        this.say('JACKPOT · INVINCIBLE');
      } else {
        this.say('LUCKY BREAK DOMAIN');
      }
    }
    this.burst(fighter.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 6, fighter.data.color, 0.7);
  }

  isBehindTarget(attacker, target) {
    const dx = attacker.position.x - target.position.x;
    const dz = attacker.position.z - target.position.z;
    const distance = Math.hypot(dx, dz);
    if (!distance) return false;
    const facingX = Math.sin(target.root.rotation.y);
    const facingZ = Math.cos(target.root.rotation.y);
    return (dx * facingX + dz * facingZ) / distance < -0.35;
  }

  castBlackFlash(fighter, skill) {
    if (fighter.dead || fighter.stun > 0 || fighter.blocking) return;
    if (fighter.blackFlashChain > 0 && fighter.blackFlashChainTimer <= 0) {
      fighter.blackFlashChain = 0;
      fighter.blackFlashQueued = false;
      fighter.cooldowns[2] = skill.cd;
    }
    if (fighter.blackFlashChain > 0 && fighter.blackFlashNextIn > 0) {
      fighter.blackFlashQueued = true;
      return;
    }
    if (fighter.blackFlashChain === 0) {
      if (fighter.blackFlashVariantTimer <= 0) return;
      if (fighter.blackFlashVariantReadyIn > 0) {
        fighter.blackFlashVariantQueued = true;
        return;
      }
    }

    const target = fighter.opponent;
    const direction = this.directionTo(fighter);
    fighter.velocity.add(direction.clone().multiplyScalar(7));
    if (target.dead || !this.inReach(fighter, 7.5, 2.2)) {
      fighter.blackFlashChain = 0;
      fighter.blackFlashChainTimer = 0;
      fighter.blackFlashQueued = false;
      fighter.blackFlashVariantTimer = 0;
      fighter.blackFlashVariantQueued = false;
      fighter.cooldowns[2] = skill.cd;
      return;
    }

    const backHit = this.isBehindTarget(fighter, target);
    const chainHit = backHit ? fighter.blackFlashChain + 1 : 0;
    const damage = backHit ? BLACK_FLASH_CHAIN_DAMAGE[chainHit - 1] : BLACK_FLASH_FRONT_DAMAGE;
    const knockback = backHit ? new THREE.Vector3() : direction.clone().multiplyScalar(18);
    const hpBefore = target.hp;
    this.hurt(target, this.damageAmount(fighter, damage), knockback, 0.45, fighter);
    if (target.hp >= hpBefore) {
      fighter.blackFlashChain = 0;
      fighter.blackFlashChainTimer = 0;
      fighter.blackFlashQueued = false;
      fighter.blackFlashVariantTimer = 0;
      fighter.blackFlashVariantQueued = false;
      fighter.cooldowns[2] = skill.cd;
      return;
    }

    target.blackFlashOutlineTimer = 0.2;
    target.blackFlashOutline.update();
    target.blackFlashOutline.visible = true;
    const impact = target.position.clone().add(new THREE.Vector3(0, 1.4, 0));
    this.burst(impact, chainHit === 4 ? 3.2 : 2.1, 0x09070b, 0.16);
    this.burst(impact, chainHit === 4 ? 3.5 : 2.4, 0xff1738, 0.2);
    if (fighter.isPlayer) {
      const label = backHit ? `BLACK FLASH ${chainHit}/4` : 'BLACK FLASH · FINISHER';
      this.say(`${label} · ${Math.round(hpBefore - target.hp)}`);
    }

    fighter.blackFlashQueued = false;
    fighter.blackFlashVariantTimer = 0;
    fighter.blackFlashVariantReadyIn = 0;
    fighter.blackFlashVariantQueued = false;
    if (backHit && chainHit < 4) {
      fighter.blackFlashChain = chainHit;
      fighter.blackFlashChainTimer = BLACK_FLASH_CHAIN_WINDOW;
      fighter.blackFlashNextIn = BLACK_FLASH_CHAIN_DELAY;
      fighter.cooldowns[2] = 0;
    } else {
      fighter.blackFlashChain = 0;
      fighter.blackFlashChainTimer = 0;
      fighter.blackFlashNextIn = 0;
      fighter.cooldowns[2] = skill.cd;
    }
  }

  cast(fighter, index) {
    if (fighter.dead || fighter.stun > 0 || fighter.blocking) return;
    const skill = fighter.data.skills[index];
    if (!skill) return;
    if (skill.kind === 'crit' &&
        (fighter.blackFlashChain > 0 || fighter.blackFlashVariantTimer > 0)) {
      this.castBlackFlash(fighter, skill);
      return;
    }
    if (fighter.cooldowns[index] > 0) return;
    fighter.cooldowns[index] = skill.cd *
      (fighter.ultimateType === 'void-mage' && fighter.ultimateTimer > 0 ? 0.65 : 1);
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
          const target = fighter.opponent;
          const hpBefore = target.hp;
          this.hurt(target, this.damageAmount(fighter, skill.damage + fighter.combo * skill.bonus),
            direction.multiplyScalar(14), 0.6, fighter);
          fighter.combo = 0;
          this.burst(target.position.clone().add(new THREE.Vector3(0, 1.4, 0)), 2.5, 0xffffff);
          if (target.hp < hpBefore && !target.dead) {
            fighter.blackFlashVariantTimer = BLACK_FLASH_CHAIN_WINDOW;
            fighter.blackFlashVariantReadyIn = BLACK_FLASH_CHAIN_DELAY;
            fighter.blackFlashVariantQueued = false;
            fighter.cooldowns[index] = 0;
            if (fighter.isPlayer) this.say('OVERDRIVE HIT · TAP 3');
          }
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
      const inputX = Number(this.keys.has('d')) - Number(this.keys.has('a'));
      const inputZ = Number(this.keys.has('s')) - Number(this.keys.has('w'));
      if (this.shiftLock) {
        const cosine = Math.cos(this.cameraYaw);
        const sine = Math.sin(this.cameraYaw);
        movement.set(inputX * cosine + inputZ * sine, 0, -inputX * sine + inputZ * cosine);
      } else {
        movement.set(inputX, 0, inputZ);
      }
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
    for (const key of [
      'stun', 'dodgeTimer', 'counterTimer', 'barrierCooldown', 'flashTimer', 'basicCooldown',
      'comboTimer', 'buffTimer', 'zoneTimer', 'dashTimer', 'dashAttackTimer', 'dashAttackCooldown',
      'evasiveTimer', 'ultimateTimer', 'ultimateInvulnerableTimer'
    ]) {
      fighter[key] = Math.max(0, fighter[key] - dt);
    }
    fighter.blackFlashOutlineTimer = Math.max(0, fighter.blackFlashOutlineTimer - dt);
    fighter.blackFlashOutline.update();
    fighter.blackFlashOutline.visible = fighter.blackFlashOutlineTimer > 0;
    if (fighter.blackFlashChain > 0) {
      fighter.blackFlashChainTimer = Math.max(0, fighter.blackFlashChainTimer - dt);
      fighter.blackFlashNextIn = Math.max(0, fighter.blackFlashNextIn - dt);
      if (fighter.blackFlashChainTimer <= 0) {
        fighter.blackFlashChain = 0;
        fighter.blackFlashQueued = false;
        fighter.blackFlashVariantTimer = 0;
        fighter.blackFlashVariantQueued = false;
        fighter.cooldowns[2] = fighter.data.skills[2].cd;
      } else if (fighter.blackFlashQueued && fighter.blackFlashNextIn <= 0) {
        fighter.blackFlashQueued = false;
        this.castBlackFlash(fighter, fighter.data.skills[2]);
      }
    } else if (fighter.blackFlashVariantTimer > 0) {
      fighter.blackFlashVariantTimer = Math.max(0, fighter.blackFlashVariantTimer - dt);
      fighter.blackFlashVariantReadyIn = Math.max(0, fighter.blackFlashVariantReadyIn - dt);
      if (fighter.blackFlashVariantTimer <= 0) {
        fighter.blackFlashVariantQueued = false;
        fighter.cooldowns[2] = fighter.data.skills[2].cd;
      } else if (fighter.blackFlashVariantQueued && fighter.blackFlashVariantReadyIn <= 0) {
        fighter.blackFlashVariantQueued = false;
        this.castBlackFlash(fighter, fighter.data.skills[2]);
      }
    }
    if (fighter.ultimateTimer <= 0) fighter.ultimateType = null;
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

    if (!fighter.dead) {
      const facing = this.directionTo(fighter);
      if (fighter.isPlayer && this.shiftLock) {
        fighter.root.rotation.y = this.cameraYaw + Math.PI;
      } else {
        const targetAngle = Math.atan2(facing.x, facing.z);
        const angleDelta = Math.atan2(
          Math.sin(targetAngle - fighter.root.rotation.y),
          Math.cos(targetAngle - fighter.root.rotation.y)
        );
        const turnSpeed = fighter.isPlayer ? Math.PI : fighter.stun > 0 ? 0 : 3;
        fighter.root.rotation.y += clamp(angleDelta, -turnSpeed * dt, turnSpeed * dt);
      }
      if (fighter.isPlayer) this.handleQInput(fighter);
      if (fighter.evasiveTimer > 0) {
        fighter.position.add(fighter.evasiveDirection.clone().multiplyScalar(24 * dt));
      } else if (fighter.dashAttackTimer > 0) {
        if (fighter.isPlayer && this.shiftLock) {
          const angle = this.cameraYaw + Math.PI;
          fighter.dashAttackDirection.set(Math.sin(angle), 0, Math.cos(angle));
        }
        fighter.position.add(fighter.dashAttackDirection.clone().multiplyScalar(30 * dt));
        if (!fighter.dashAttackHit && this.inReach(fighter, 2.4)) {
          fighter.dashAttackHit = true;
          this.hurt(fighter.opponent, this.damageAmount(fighter, fighter.data.basic * 0.55),
            fighter.dashAttackDirection.clone().multiplyScalar(7), 0.55, fighter);
        }
      } else if (fighter.stun <= 0 && (fighter.isPlayer || this.roundStart <= 0)) {
        this.control(fighter, dt);
      }
      const canBlock = fighter.stun <= 0 && fighter.dashTimer <= 0 &&
        fighter.dashAttackTimer <= 0 && fighter.evasiveTimer <= 0 &&
        ((fighter.blocking && fighter.guard > 0) || fighter.guard > 15);
      fighter.blocking = fighter.wantBlock && canBlock;
      if (fighter.blocking) fighter.blockTimer += dt;
      else fighter.blockTimer = 0;
      if (fighter.dashTimer > 0 && !fighter.dashHit && this.inReach(fighter, 2.2)) {
        fighter.dashHit = true;
        this.hurt(fighter.opponent, this.damageAmount(fighter, fighter.dashDamage), facing.multiplyScalar(10), 0.5, fighter);
      }
      if (fighter.ultimateTimer > 0 && fighter.ultimateType === 'brawler') {
        fighter.ultimateTick -= dt;
        if (fighter.ultimateTick <= 0) {
          fighter.ultimateTick = 0.4;
          if (!fighter.opponent.dead && this.distanceTo(fighter) < 16) {
            const slashDamage = this.damageAmount(fighter, 3) * (fighter.opponent.blocking ? 0.4 : 1);
            this.hurt(fighter.opponent, slashDamage, new THREE.Vector3(), 0, fighter, false);
            this.burst(fighter.opponent.position.clone().add(new THREE.Vector3(0, 1.3, 0)), 1.2, 0x9de8ff, 0.16);
          }
        }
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
    const fraction = this.player.hp / this.player.maxHp;
    $('#player-hp', this.screen).style.width = `${fraction * 100}%`;
    $('#player-hp', this.screen).style.backgroundColor = fraction > 0.6 ? '#46df7a' : fraction > 0.3 ? '#f2c84b' : '#f35465';
    $('#player-hp-text', this.screen).textContent = `${Math.ceil(this.player.hp)} / ${this.player.maxHp}`;
    this.player.cooldownElements.forEach((button, index) => {
      const cooldown = this.player.cooldowns[index];
      const isOverdrive = this.player.data.skills[index].name === 'Overdrive Hit';
      const chainCount = isOverdrive ? this.player.blackFlashChain : 0;
      const variantOpen = isOverdrive && this.player.blackFlashVariantTimer > 0;
      $('small', button).textContent = chainCount > 0 ? `CHAIN ${chainCount}/4` :
        variantOpen ? this.player.blackFlashVariantReadyIn > 0
          ? `WAIT ${this.player.blackFlashVariantReadyIn.toFixed(1)}s`
          : 'BLACK FLASH · 3'
          : cooldown > 0 ? `${cooldown.toFixed(1)}s` : 'READY';
      button.disabled = (cooldown > 0 && chainCount === 0 && !variantOpen) || this.player.dead;
      button.classList.toggle('cooling', cooldown > 0 && chainCount === 0 && !variantOpen);
    });
    $('#solo-evasive-charge', this.screen).textContent = this.player.evasiveCharges ? 'READY' : 'EMPTY';
    $('#solo-evasive-meter', this.screen).style.width = `${this.player.evasiveCharges * 100}%`;
    $('#solo-ultimate-value', this.screen).textContent = this.player.ultimateMeter >= 100
      ? 'READY · G'
      : `${Math.floor(this.player.ultimateMeter)}%`;
    $('#solo-ultimate-meter', this.screen).style.width = `${this.player.ultimateMeter}%`;
    $('#solo-respawn', this.screen).classList.toggle('hidden', !this.player.dead);
    if (this.player.dead) {
      const message = $('#fight-message', this.screen);
      message.textContent = 'DOWNED · PRESS R TO RESPAWN';
      message.classList.remove('fade');
    }
  }

  say(message) {
    if (this.player?.dead && message !== 'DOWNED · PRESS R TO RESPAWN') return;
    const element = $('#fight-message', this.screen);
    element.textContent = message;
    element.classList.remove('fade');
    clearTimeout(this.messageTimeout);
    this.messageTimeout = setTimeout(() => {
      if (!this.player?.dead) element.classList.add('fade');
    }, 850);
  }

  loop() {
    if (this.ended) return;
    this.animationFrame = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.roundStart > 0) {
      this.roundStart = Math.max(0, this.roundStart - dt);
      if (this.roundStart === 0) this.say('FIGHT!');
    }
    if (this.enemy.dead && performance.now() >= this.enemy.respawnAt) this.respawnFighter(this.enemy);
    this.updateFighter(this.player, dt);
    this.updateFighter(this.enemy, dt);
    this.updateProjectiles(dt);
    this.updateEffects(dt);
    const midpoint = this.player.position.clone().add(this.enemy.position).multiplyScalar(0.5);
    const focus = (this.shiftLock ? this.player.position : midpoint).clone();
    focus.y = 1.2;
    const facing = this.player.root.rotation.y;
    const cameraYaw = this.shiftLock ? this.cameraYaw : facing + Math.PI;
    const separation = this.player.position.distanceTo(this.enemy.position);
    const distance = clamp(9 + separation * 0.3, 10, 20);
    const cameraHeight = this.shiftLock
      ? Math.tan(this.cameraPitch) * distance
      : 4.5 + distance * 0.35;
    const desired = focus.clone().add(new THREE.Vector3(
      Math.sin(cameraYaw) * distance,
      cameraHeight,
      Math.cos(cameraYaw) * distance
    ));
    const safePosition = avoidCameraObstruction(focus, desired, this.cameraBlockers, this.cameraRaycaster);
    const blocked = safePosition !== desired;
    if (blocked) this.camera.position.copy(safePosition);
    else this.camera.position.lerp(safePosition, Math.min(1, dt * 4));
    this.camera.lookAt(focus.x, focus.y, focus.z);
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
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    for (const fighter of [this.player, this.enemy]) {
      this.scene.remove(fighter.blackFlashOutline);
      fighter.blackFlashOutline.geometry.dispose();
      fighter.blackFlashOutline.material.dispose();
    }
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
const MULTIPLAYER_ARENA_RADIUS = 54;

class MultiplayerFight {
  constructor(socket, payload, character, onExit) {
    this.socket = socket;
    this.payload = payload;
    this.character = character;
    this.skills = ROSTER[character]?.skills || ROSTER['Void Mage'].skills;
    this.onExit = onExit;
    this.screen = document.querySelector('#game-screen');
    this.keys = new Set();
    this.players = new Map();
    this.selfId = socket.id;
    this.shiftLock = false;
    this.cameraYaw = (payload.players.find(player => player.id === socket.id)?.angle ?? Math.PI) + Math.PI;
    this.cameraPitch = 0.35;
    this.isDead = false;
    this.wantRespawn = false;
    this.wantUltimate = false;
    this.ended = false;
    this.lastAttack = false;
    this.lastInput = 0;
    this.effects = [];
    this.setUpScreen();
    this.setUpScene();
    this.bindInput();
    payload.players.forEach(player => this.upsertPlayer(player));
    this.onState = state => this.updateState(state);
    this.socket.on('match:state', this.onState);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.screen);
    this.resize();
    this.updateState({ players: payload.players });
    this.onFx = effect => this.showCombatFx(effect);
    this.socket.on('match:fx', this.onFx);
    this.loop = this.loop.bind(this);
    this.animationFrame = requestAnimationFrame(this.loop);
  }

  setUpScreen() {
    this.screen.innerHTML = `
      <div class="game-world" id="game-world"></div>
      <div class="game-topbar">
        <div class="game-top-left">
          <button class="game-exit" id="exit-game" type="button">EXIT MATCH</button>
          <button class="game-lock-toggle" id="shift-lock-toggle" type="button" aria-pressed="false">SHIFT OFF</button>
        </div>
        <div class="game-brand">SORCERER <b>SHOWDOWN</b><small>FREE-FOR-ALL · 10 PLAYER CAPACITY</small></div>
        <div class="game-live" id="game-live"><i></i> LIVE</div>
      </div>
      <div class="game-player-health health-card">
        <div class="health-label"><span id="game-player-name">YOU</span><b id="game-player-hp"></b></div>
        <div class="health-track"><i id="game-player-health-fill"></i></div>
        <div class="game-meters">
          <div class="game-meter"><span>EVASIVE</span><b id="network-evasive-charge"></b></div>
          <div class="meter-track evasive-meter"><i id="network-evasive-meter"></i></div>
          <div class="game-meter"><span>ULT · G</span><b id="network-ultimate-value"></b></div>
          <div class="meter-track ultimate-meter"><i id="network-ultimate-meter"></i></div>
        </div>
      </div>
      <div class="fight-message" id="fight-message">FIGHT!</div>
      <div class="game-bottom">
        <div class="game-abilities network-abilities">
          <button class="game-respawn hidden" id="network-respawn" type="button">RESPAWN</button>
        </div>
      </div>`;
    this.world = $('#game-world', this.screen);
    const abilities = $('.game-abilities', this.screen);
    const respawn = $('#network-respawn', this.screen);
    this.skillCooldownElements = this.skills.map((skill, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ability-button network-skill-button';
      button.title = `${skill.name} · Press ${index + 1}`;
      button.innerHTML = `<span class="ability-key">${index + 1}</span><b></b><small>READY</small>`;
      $('b', button).textContent = skill.name;
      button.addEventListener('click', () => { this.networkSkill = index; });
      abilities.insertBefore(button, respawn);
      return button;
    });
    if (this.payload.roomCode) {
      const codeButton = document.createElement('button');
      codeButton.className = 'game-room-code';
      codeButton.type = 'button';
      codeButton.textContent = `CODE ${this.payload.roomCode}`;
      codeButton.title = 'Copy private room code';
      codeButton.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(this.payload.roomCode);
          codeButton.textContent = 'CODE COPIED';
        } catch (error) {
          console.error('Could not copy private room code:', error);
          codeButton.textContent = 'COPY FAILED';
        }
      });
      $('#game-live', this.screen).appendChild(codeButton);
    }
    $('#exit-game', this.screen).addEventListener('click', () => this.exit());
    $('#network-respawn', this.screen).addEventListener('click', () => {
      if (this.isDead) this.wantRespawn = true;
    });
  }

  setUpScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x080d18);
    this.scene.fog = new THREE.Fog(0x080d18, MULTIPLAYER_ARENA_RADIUS * 1.1, MULTIPLAYER_ARENA_RADIUS * 3);
    this.camera = new THREE.PerspectiveCamera(43, 1, 0.1, MULTIPLAYER_ARENA_RADIUS * 6);
    this.camera.position.set(0, 11, 24);
    this.cameraBlockers = [];
    this.cameraRaycaster = new THREE.Raycaster();
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.world.appendChild(this.renderer.domElement);

    this.scene.add(new THREE.HemisphereLight(0xb6d5ff, 0x1b1827, 2.2));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.6);
    keyLight.position.set(-7, 14, 8);
    this.scene.add(keyLight);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(MULTIPLAYER_ARENA_RADIUS + 10, 64),
      new THREE.MeshStandardMaterial({ color: 0x263344, roughness: 0.86, metalness: 0.1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.1;
    this.scene.add(ground);

    const grid = new THREE.GridHelper(MULTIPLAYER_ARENA_RADIUS * 2, MULTIPLAYER_ARENA_RADIUS * 2, 0x52728a, 0x35485c);
    grid.position.y = -0.02;
    this.scene.add(grid);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(MULTIPLAYER_ARENA_RADIUS, 0.28, 8, 96),
      new THREE.MeshStandardMaterial({ color: 0x55caff, emissive: 0x168ac4, emissiveIntensity: 1 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.02;
    this.scene.add(ring);

    for (let index = 0; index < 8; index += 1) {
      const angle = index / 8 * Math.PI * 2;
      const building = new THREE.Mesh(
        new THREE.BoxGeometry(12, 12 + (index % 3) * 5, 12),
        new THREE.MeshStandardMaterial({ color: 0x28394b, roughness: 0.78 })
      );
      building.position.set(
        Math.cos(angle) * (MULTIPLAYER_ARENA_RADIUS + 20),
        building.geometry.parameters.height / 2 - 0.1,
        Math.sin(angle) * (MULTIPLAYER_ARENA_RADIUS + 20)
      );
      this.scene.add(building);
      this.cameraBlockers.push(building);
    }
    this.scene.updateMatrixWorld(true);
  }

  upsertPlayer(player) {
    let fighter = this.players.get(player.id);
    if (!fighter) {
      const color = MULTIPLAYER_COLORS[player.fighter] || 0x1679bd;
      const root = new THREE.Group();
      const bodyMaterial = new THREE.MeshStandardMaterial({ color, roughness: 0.56, metalness: 0.12 });
      const pantsMaterial = new THREE.MeshStandardMaterial({ color: 0x202c44, roughness: 0.8 });
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 1.18, 0.56),
        bodyMaterial
      );
      body.position.y = 1.38;
      root.add(body);
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.7, 0.68),
        new THREE.MeshStandardMaterial({ color: 0xe7c99e, roughness: 0.78 })
      );
      head.position.y = 2.28;
      root.add(head);
      const arms = [];
      const legs = [];
      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.9, 0.34), bodyMaterial);
        arm.position.set(side * 0.68, 1.35, 0);
        root.add(arm);
        arms.push(arm);
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.9, 0.42), pantsMaterial);
        leg.position.set(side * 0.25, 0.45, 0);
        root.add(leg);
        legs.push(leg);
      }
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
        target.position.set(0, 0.1, 0.3);
        body.add(target);
      }
      this.scene.add(root);
      fighter = {
        root,
        body,
        head,
        arms,
        legs,
        materials: [bodyMaterial, head.material, pantsMaterial],
        targetPosition: new THREE.Vector3(player.x, 0, player.z),
        guard: null,
        state: player,
        ragdolled: false
      };
      const guard = new THREE.Mesh(
        new THREE.TorusGeometry(0.72, 0.09, 8, 24),
        new THREE.MeshBasicMaterial({
          color: 0x6ae6ff,
          transparent: true,
          opacity: 0.9,
          depthWrite: false
        })
      );
      guard.position.set(0, 1.45, 0.58);
      guard.scale.set(1, 1.15, 0.6);
      guard.visible = false;
      root.add(guard);
      fighter.guard = guard;
      fighter.blackFlashOutline = new THREE.BoxHelper(root, 0xff1538);
      fighter.blackFlashOutline.visible = false;
      fighter.blackFlashUntil = 0;
      this.scene.add(fighter.blackFlashOutline);
      this.players.set(player.id, fighter);
    }
    fighter.state = player;
    fighter.targetPosition.set(player.x, 0, player.z);
  }

  showCombatFx(effect) {
    if (!effect || typeof effect.type !== 'string') return;
    const color = effect.type === 'blackflash' ? 0xff1738 :
      effect.type === 'overdrive' ? 0xe87b2d :
      effect.blocked ? 0x75eaff :
      MULTIPLAYER_COLORS[effect.fighter] || 0xffdf75;
    const group = new THREE.Group();
    const addRing = (x, z, radius, ringColor = color, y = 0.08) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius, Math.max(0.06, radius * 0.055), 6, 32),
        new THREE.MeshBasicMaterial({
          color: ringColor,
          transparent: true,
          opacity: 0.92,
          depthWrite: false
        })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, y, z);
      group.add(ring);
    };

    if (effect.type === 'm1') {
      addRing(effect.x, effect.z, 0.85);
      const attacker = this.players.get(effect.id);
      if (attacker) attacker.attackUntil = performance.now() + 220;
    } else if (effect.type === 'overdrive') {
      addRing(effect.x, effect.z, 2.4, 0xffffff);
      addRing(effect.x, effect.z, 2.8, 0xe87b2d, 0.14);
    } else if (effect.type === 'blackflash') {
      const radius = effect.chainHit === 4 ? 3.2 : 2.2;
      addRing(effect.x, effect.z, radius, 0x09070b);
      addRing(effect.x, effect.z, radius + 0.3, 0xff1738, 0.14);
      const target = this.players.get(effect.targetId);
      if (target) target.blackFlashUntil = performance.now() + 220;
      if (effect.id === this.selfId) {
        const label = effect.backHit ? `BLACK FLASH ${effect.chainHit}/4` : 'BLACK FLASH · FINISHER';
        $('#fight-message', this.screen).textContent = `${label} · ${Math.round(effect.damage)}`;
        $('#fight-message', this.screen).classList.remove('fade');
        this.combatMessageUntil = performance.now() + 700;
      }
    } else if (effect.type === 'skill') {
      const radius = effect.skill === 3 ? 5 : 3.2;
      addRing(effect.x, effect.z, radius);
    } else if (effect.type === 'dash' || effect.type === 'dash-hit') {
      addRing(effect.x, effect.z, effect.type === 'dash' ? 1.25 : 1.7);
    } else if (effect.type === 'ultimate') {
      addRing(effect.x, effect.z, 8);
      addRing(effect.x, effect.z, 12, 0xffffff, 0.12);
    } else if (effect.type === 'domain-slash') {
      addRing(effect.x, effect.z, 1.4, effect.blocked ? 0x75eaff : 0xff5d74);
    } else {
      return;
    }

    const addImpact = hit => addRing(hit.x, hit.z, hit.blocked ? 1.15 : 0.75,
      hit.blocked ? 0x75eaff : 0xfff0a3, 0.16);
    if (Array.isArray(effect.hits)) effect.hits.forEach(addImpact);
    if (effect.type === 'dash-hit' || effect.type === 'domain-slash') {
      addRing(effect.x, effect.z, 1.9, effect.blocked ? 0x75eaff : 0xfff0a3, 0.16);
    }
    this.scene.add(group);
    this.effects.push({ group, createdAt: performance.now(), duration: effect.type === 'ultimate' ? 850 : 360 });
  }

  updateState(state) {
    const ids = new Set(state.players.map(player => player.id));
    for (const [id, fighter] of this.players) {
      if (!ids.has(id)) {
        this.scene.remove(fighter.root);
        this.scene.remove(fighter.blackFlashOutline);
        fighter.blackFlashOutline.geometry.dispose();
        fighter.blackFlashOutline.material.dispose();
        this.players.delete(id);
      }
    }
    state.players.forEach(player => this.upsertPlayer(player));
    const self = state.players.find(player => player.id === this.selfId);
    this.isDead = Boolean(self?.dead);
    if (self) {
      const health = Math.max(0, self.hp) / self.maxHp;
      $('#game-player-name', this.screen).textContent = `${self.name} · YOU`;
      $('#game-player-hp', this.screen).textContent = `${Math.max(0, self.hp)} / ${self.maxHp}`;
      $('#game-player-health-fill', this.screen).style.width = `${health * 100}%`;
      $('#game-player-health-fill', this.screen).style.backgroundColor =
        health > 0.6 ? '#46df7a' : health > 0.3 ? '#f2c84b' : '#f35465';
      $('#network-evasive-charge', this.screen).textContent = self.evasiveCharges ? 'READY' : 'EMPTY';
      $('#network-evasive-meter', this.screen).style.width = `${self.evasiveCharges ? 100 : 0}%`;
      $('#network-ultimate-value', this.screen).textContent = self.ultimateMeter >= 100
        ? 'READY · G'
        : `${Math.floor(self.ultimateMeter || 0)}%`;
      $('#network-ultimate-meter', this.screen).style.width = `${clamp(self.ultimateMeter || 0, 0, 100)}%`;
      this.skillCooldownElements.forEach((button, index) => {
        const cooldown = Math.max(0, self.skillCooldown?.[index] || 0);
        const isOverdrive = self.fighter === 'brawler' && index === 2;
        const chainCount = isOverdrive ? self.blackFlashChain || 0 : 0;
        const variantOpen = isOverdrive && self.blackFlashVariantOpen;
        $('small', button).textContent = chainCount > 0 ? `CHAIN ${chainCount}/4` :
          variantOpen ? self.blackFlashVariantReadyIn > 0
            ? `WAIT ${self.blackFlashVariantReadyIn.toFixed(1)}s`
            : 'BLACK FLASH · 3'
            : cooldown > 0 ? `${cooldown.toFixed(1)}s` : 'READY';
        button.disabled = (cooldown > 0 && chainCount === 0 && !variantOpen) || self.dead;
        button.classList.toggle('cooling', cooldown > 0 && chainCount === 0 && !variantOpen);
      });
      if (self.ultimateType && self.ultimateType !== this.lastUltimateType) {
        const message = $('#fight-message', this.screen);
        const isJackpot = self.ultimateType === 'gambler' && self.jackpotUntil > Date.now();
        message.textContent = isJackpot ? 'JACKPOT · INVINCIBLE' :
          self.ultimateType === 'void-mage' ? 'VOID DOMAIN · 14s' :
            self.ultimateType === 'brawler' ? 'RIFT TEMPEST DOMAIN' : 'LUCKY BREAK DOMAIN';
        message.classList.remove('fade');
        clearTimeout(this.messageTimeout);
        this.messageTimeout = setTimeout(() => {
          if (!this.isDead) message.classList.add('fade');
        }, 1800);
      }
      this.lastUltimateType = self.ultimateType;
    }

    const message = $('#fight-message', this.screen);
    if (this.isDead) {
      message.textContent = 'DOWNED · PRESS R TO RESPAWN';
      message.classList.remove('fade');
    } else if (!self?.ultimateType && performance.now() >= (this.combatMessageUntil || 0)) {
      message.textContent = '';
      message.classList.add('fade');
    }
    $('#network-respawn', this.screen).classList.toggle('hidden', !this.isDead);
  }

  bindInput() {
    this.onKeyDown = event => {
      const key = event.key.toLowerCase();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) event.preventDefault();
      if (key === 'shift') {
        event.preventDefault();
        if (!event.repeat) this.toggleShiftLock();
        return;
      }
      if (key === 'r') {
        if (this.isDead) this.wantRespawn = true;
        return;
      }
      if (key === 'g') {
        if (!event.repeat) this.wantUltimate = true;
        return;
      }
      this.keys.add(key);
      if (event.repeat) return;
      if (/^[1-4]$/.test(key)) this.networkSkill = Number(key) - 1;
    };
    this.onKeyUp = event => this.keys.delete(event.key.toLowerCase());
    this.onMouseMove = event => {
      if (this.shiftLock && document.pointerLockElement === this.renderer.domElement) {
        this.cameraYaw -= event.movementX * 0.0025;
        this.cameraPitch = clamp(this.cameraPitch + event.movementY * 0.002, 0.2, 1);
      }
    };
    this.onPointerLockChange = () => {
      if (document.pointerLockElement !== this.renderer.domElement && this.shiftLock) {
        this.shiftLock = false;
        this.updateShiftLockButton();
      }
    };
    this.onBlur = () => this.keys.clear();
    this.onPointerDown = event => {
      if (event.button === 0 && event.target === this.renderer.domElement) this.lastAttack = true;
    };
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    $('#shift-lock-toggle', this.screen).addEventListener('click', () => this.toggleShiftLock());
  }

  updateShiftLockButton() {
    const button = $('#shift-lock-toggle', this.screen);
    button.textContent = `SHIFT ${this.shiftLock ? 'ON' : 'OFF'}`;
    button.setAttribute('aria-pressed', String(this.shiftLock));
  }

  toggleShiftLock() {
    if (this.shiftLock) {
      this.shiftLock = false;
      this.updateShiftLockButton();
      if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
      return;
    }

    const self = this.players.get(this.selfId);
    if (self) this.cameraYaw = (self.state.angle || 0) + Math.PI;
    this.shiftLock = true;
    this.updateShiftLockButton();
    if (typeof this.renderer.domElement.requestPointerLock !== 'function') {
      this.shiftLock = false;
      this.updateShiftLockButton();
      console.warn('Shift lock is unavailable in this browser.');
      return;
    }

    try {
      const request = this.renderer.domElement.requestPointerLock();
      if (request && typeof request.catch === 'function') {
        request.catch(error => {
          console.warn('Could not enable shift lock:', error);
          this.shiftLock = false;
          this.updateShiftLockButton();
        });
      }
    } catch (error) {
      console.warn('Could not enable shift lock:', error);
      this.shiftLock = false;
      this.updateShiftLockButton();
    }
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

    const frameTime = performance.now();
    const frameDelta = Math.min(0.05, (frameTime - (this.lastFrameTime || frameTime)) / 1000);
    this.lastFrameTime = frameTime;
    const positionBlend = 1 - Math.exp(-frameDelta * 20);
    const inputX = Number(this.keys.has('d')) - Number(this.keys.has('a'));
    const inputZ = Number(this.keys.has('s')) - Number(this.keys.has('w'));
    const cosine = Math.cos(this.cameraYaw);
    const sine = Math.sin(this.cameraYaw);
    const x = this.shiftLock ? inputX * cosine + inputZ * sine : inputX;
    const z = this.shiftLock ? -inputX * sine + inputZ * cosine : inputZ;
    const now = performance.now();
    if (now - this.lastInput > 50) {
      this.socket.emit('match:input', {
        x,
        z,
        attack: this.lastAttack,
        skill: this.networkSkill ?? null,
        respawn: this.wantRespawn,
        dash: this.keys.has('q'),
        dashBack: this.keys.has('q') && this.keys.has('s') && !this.keys.has('w'),
        evasive: this.keys.has('q') ? Number(this.keys.has('d')) - Number(this.keys.has('a')) : 0,
        ultimate: this.wantUltimate,
        block: this.keys.has('f'),
        facing: this.shiftLock ? this.cameraYaw + Math.PI : null
      });
      this.lastAttack = false;
      this.networkSkill = null;
      this.wantRespawn = false;
      this.wantUltimate = false;
      this.lastInput = now;
    }

    for (const fighter of this.players.values()) {
      const state = fighter.state;
      if (fighter.root.position.distanceToSquared(fighter.targetPosition) > 64) {
        fighter.root.position.copy(fighter.targetPosition);
      } else {
        fighter.root.position.lerp(fighter.targetPosition, positionBlend);
      }
      const angleDelta = Math.atan2(
        Math.sin((state.angle || 0) - fighter.root.rotation.y),
        Math.cos((state.angle || 0) - fighter.root.rotation.y)
      );
      fighter.root.rotation.y += angleDelta * positionBlend;
      fighter.guard.visible = Boolean(state.blocking && !state.dead);
      fighter.blackFlashOutline.visible = fighter.blackFlashUntil > frameTime;
      if (fighter.blackFlashOutline.visible) fighter.blackFlashOutline.update();
      const attacking = fighter.attackUntil > frameTime;
      fighter.arms[0].rotation.x = state.blocking ? -0.95 : attacking ? -1.15 : 0;
      fighter.arms[1].rotation.x = state.blocking ? -0.95 : 0;
      fighter.arms[0].rotation.z = state.blocking ? 0.45 : 0;
      fighter.arms[1].rotation.z = state.blocking ? -0.45 : 0;
      if (state.dead) {
        if (!fighter.ragdolled) {
          fighter.body.position.set(0, 0.58, 0);
          fighter.body.rotation.set(0, 0, Math.PI / 2);
          fighter.head.position.set(0, 0.5, 0.85);
          fighter.head.rotation.set(0.2, 0, -0.5);
          fighter.arms[0].position.set(-0.65, 0.55, 0.45);
          fighter.arms[0].rotation.set(0.2, 0, -1.15);
          fighter.arms[1].position.set(0.65, 0.42, -0.35);
          fighter.arms[1].rotation.set(-0.15, 0, 1.25);
          fighter.legs[0].position.set(-0.38, 0.28, -0.55);
          fighter.legs[0].rotation.set(0.1, 0, -0.7);
          fighter.legs[1].position.set(0.42, 0.3, -0.65);
          fighter.legs[1].rotation.set(-0.1, 0, 0.75);
          fighter.ragdolled = true;
        }
        fighter.materials.forEach(material => {
          material.transparent = true;
          material.opacity = 0.72;
        });
      } else {
        if (fighter.ragdolled) {
          fighter.body.position.set(0, 1.38, 0);
          fighter.body.rotation.set(0, 0, 0);
          fighter.head.position.set(0, 2.28, 0);
          fighter.head.rotation.set(0, 0, 0);
          fighter.arms[0].position.set(-0.68, 1.35, 0);
          fighter.arms[1].position.set(0.68, 1.35, 0);
          fighter.legs[0].position.set(-0.25, 0.45, 0);
          fighter.legs[1].position.set(0.25, 0.45, 0);
          fighter.arms.forEach(arm => arm.rotation.set(0, 0, 0));
          fighter.legs.forEach(leg => leg.rotation.set(0, 0, 0));
          fighter.materials.forEach(material => {
            material.transparent = false;
            material.opacity = 1;
          });
          fighter.ragdolled = false;
        }
      }
    }

    for (let index = this.effects.length - 1; index >= 0; index -= 1) {
      const effect = this.effects[index];
      const progress = (frameTime - effect.createdAt) / effect.duration;
      if (progress >= 1) {
        this.scene.remove(effect.group);
        effect.group.traverse(object => {
          if (object.geometry) object.geometry.dispose();
          if (object.material) object.material.dispose();
        });
        this.effects.splice(index, 1);
        continue;
      }
      effect.group.scale.setScalar(1 + progress * 0.8);
      effect.group.traverse(object => {
        if (object.material) object.material.opacity = 0.92 * (1 - progress);
      });
    }

    const self = this.players.get(this.selfId);
    const focus = self?.root.position.clone().add(new THREE.Vector3(0, 1.2, 0)) || new THREE.Vector3(0, 1.2, 0);
    const cameraYaw = this.shiftLock ? this.cameraYaw : (self?.state.angle || 0) + Math.PI;
    const cameraHeight = this.shiftLock ? Math.tan(this.cameraPitch) * 10 : 6.5;
    const desired = focus.clone().add(new THREE.Vector3(
      Math.sin(cameraYaw) * 10,
      cameraHeight,
      Math.cos(cameraYaw) * 10
    ));
    const safePosition = avoidCameraObstruction(focus, desired, this.cameraBlockers, this.cameraRaycaster);
    if (safePosition !== desired) this.camera.position.copy(safePosition);
    else this.camera.position.lerp(safePosition, 0.12);
    this.camera.lookAt(focus.x, focus.y, focus.z);
    this.renderer.render(this.scene, this.camera);
  }

  exit() {
    if (this.ended) return;
    this.ended = true;
    cancelAnimationFrame(this.animationFrame);
    clearTimeout(this.messageTimeout);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.socket.off('match:state', this.onState);
    this.socket.off('match:fx', this.onFx);
    for (const effect of this.effects) {
      this.scene.remove(effect.group);
      effect.group.traverse(object => {
        if (object.geometry) object.geometry.dispose();
        if (object.material) object.material.dispose();
      });
    }
    this.effects.length = 0;
    for (const fighter of this.players.values()) {
      this.scene.remove(fighter.blackFlashOutline);
      fighter.blackFlashOutline.geometry.dispose();
      fighter.blackFlashOutline.material.dispose();
    }
    this.resizeObserver.disconnect();
    this.renderer.dispose();
    this.onExit();
  }
}

export function startMultiplayerFight(socket, payload, character, onExit) {
  return new MultiplayerFight(socket, payload, character, onExit);
}
