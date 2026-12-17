
import * as THREE from 'three';
import { io } from 'socket.io-client';
import './style.css';

// Guest identity
const guestId = 'guest_' + (
  crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)
);

let currentUser = {
  uid: guestId,
  displayName: 'Guest_' + Math.floor(1000 + Math.random() * 9000)
};

const $ = selector => document.querySelector(selector);

const fighterNames = new Map([
  ['void-mage', 'Void Mage'],
  ['brawler', 'Brawler'],
  ['gambler', 'Gambler']
]);
const fighterCards = [...document.querySelectorAll('.fighters .fighter[data-fighter]')];
let savedFighter = null;
try {
  savedFighter = localStorage.getItem('cursedclash:selected-fighter');
} catch {
  // Selection still works if browser storage is unavailable.
}

let selectedFighter =
  fighterCards.find(card => card.dataset.fighter === savedFighter)?.dataset.fighter ||
  fighterCards.find(card => card.classList.contains('active'))?.dataset.fighter ||
  fighterCards[0]?.dataset.fighter ||
  'void-mage';

function fighterDisplayName(id) {
  return fighterNames.get(id) || fighterNames.get('void-mage');
}

function syncFighterSelection() {
  fighterCards.forEach(item => {
    const isSelected = item.dataset.fighter === selectedFighter;
    item.classList.toggle('active', isSelected);
    item.setAttribute('aria-pressed', String(isSelected));
  });

  $('#fighter-status').textContent = `Selected fighter: ${fighterDisplayName(selectedFighter)}`;
}

function selectFighter(card) {
  if (!fighterNames.has(card.dataset.fighter)) return;

  selectedFighter = card.dataset.fighter;
  try {
    localStorage.setItem('cursedclash:selected-fighter', selectedFighter);
  } catch {
    // The selected fighter remains active until the page is closed.
  }

  syncFighterSelection();
  toast(`${fighterDisplayName(selectedFighter)} selected`);
}

syncFighterSelection();

fighterCards.forEach(card => {
  card.addEventListener('click', () => selectFighter(card));
});

function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(
    () => $('#toast').classList.remove('show'),
    2600
  );
}

function playerInfo() {
  return {
    uid: currentUser.uid,
    name: currentUser.displayName,
    fighter: selectedFighter
  };
}

// Guest account UI
$('#account-status').textContent = currentUser.displayName;
$('#auth-button').textContent = 'Playing as Guest';
$('#auth-button').onclick = () => {
  toast('You are playing as a guest!');
};

// Socket connection
const socket = io('https://cursedclash-s5xj.onrender.com', {
  autoConnect: true
});

socket.on('connect', () => {
  $('#connection-state').innerHTML = '<i class="ok"></i> Connected';
  socket.emit('lobbies:list');
});

socket.on('disconnect', () => {
  $('#connection-state').innerHTML = '<i class="bad"></i> Disconnected';
});

socket.on('connect_error', error => {
  console.error('Socket connection error:', error);
  toast('Server connection failed. Please try again.');
});

socket.on('lobbies:update', rooms => {
  const list = $('#lobby-list');

  if (!rooms.length) {
    list.innerHTML =
      '<div class="empty">No public rooms yet. Create one and be the first!</div>';
    return;
  }

  list.innerHTML = rooms.map(room => `
    <div class="lobby-row">
      <div>
        <b>${escapeHtml(room.name)}</b>
        <small>${room.players}/${room.maxPlayers} PLAYERS · PUBLIC</small>
      </div>
      <button class="join-lobby" data-id="${escapeHtml(room.id)}">JOIN</button>
    </div>
  `).join('');

  list.querySelectorAll('button').forEach(button => {
    button.onclick = () => joinRoom(button.dataset.id);
  });
});

socket.on('room:joined', room => {
  toast(`Joined ${room.name} as ${fighterDisplayName(selectedFighter)}`);
  if (room.isPrivate) showRoom(room.code, room.members);
});

socket.on('room:error', message => toast(message));

socket.on('room:members', members => {
  $('#room-members').textContent =
    members
      .map(member => `${member.name} — ${fighterDisplayName(member.fighter)}`)
      .join(' · ');
});

socket.on('match:started', () =>
  toast('Match starting! Multiplayer combat is the next development stage.')
);

socket.on('friend:notice', message => toast(message));

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function joinRoom(id) {
  socket.emit('room:join-public', {
    id,
    player: playerInfo()
  });
}

function showRoom(code, members = []) {
  $('#created-code').textContent = code;
  $('#room-members').textContent =
    members.map(member => member.name).join(' · ');
  $('#room-modal').classList.remove('hidden');
}

$('#quick-play').onclick = () => {
  socket.emit('room:quick-play', { player: playerInfo() });
};

$('#create-private').onclick = () => {
  socket.emit('room:create-private', { player: playerInfo() });
};

$('#join-private').onclick = () => {
  socket.emit('room:join-private', {
    code: $('#room-code').value.trim().toUpperCase(),
    player: playerInfo()
  });
};

$('#refresh').onclick = () => socket.emit('lobbies:list');

$('#close-modal').onclick = () =>
  $('#room-modal').classList.add('hidden');

$('#copy-code').onclick = async () => {
  await navigator.clipboard.writeText($('#created-code').textContent);
  toast('Room code copied');
};

$('#start-match').onclick = () => socket.emit('room:start');

$('#add-friend').onclick = () => {
  const name = $('#friend-name').value.trim();

  if (!name) return toast('Enter a username first');

  socket.emit('friend:request', {
    targetName: name,
    player: playerInfo()
  });
};

document.querySelectorAll('.tab').forEach(tab => {
  tab.onclick = () => {
    document.querySelectorAll('.tab').forEach(item =>
      item.classList.toggle('selected', item === tab)
    );

    $('#public-view').classList.toggle(
      'hidden',
      tab.dataset.tab !== 'public'
    );

    $('#private-view').classList.toggle(
      'hidden',
      tab.dataset.tab !== 'private'
    );
  };
});

// Three.js arena backdrop
const host = $('#scene');
const scene = new THREE.Scene();

scene.background = new THREE.Color(0x090d19);
scene.fog = new THREE.FogExp2(0x090d19, 0.035);

const camera = new THREE.PerspectiveCamera(
  48, innerWidth / innerHeight, 0.1, 100
);

camera.position.set(0, 7, 17);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true
});

renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
host.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0x91aaff, 0x171326, 2));

const key = new THREE.DirectionalLight(0x9dbaff, 2.5);
key.position.set(5, 10, 5);
scene.add(key);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(80, 80),
  new THREE.MeshStandardMaterial({
    color: 0x101a2b,
    roughness: 0.85
  })
);

floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.05;
scene.add(floor);

const grid = new THREE.GridHelper(70, 50, 0x24456c, 0x172b47);
grid.position.y = 0.005;
scene.add(grid);

function fighter(x, color, accent) {
  const group = new THREE.Group();
  group.position.x = x;
  scene.add(group);

  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.55,
    metalness: 0.15
  });

  const glow = new THREE.MeshStandardMaterial({
    color: accent,
    emissive: accent,
    emissiveIntensity: 1.4
  });

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 1.35, 0.65),
    material
  );
  body.position.y = 1.35;
  group.add(body);

  const head = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 0.75, 0.7),
    new THREE.MeshStandardMaterial({ color: 0xe8cba8 })
  );
  head.position.y = 2.45;
  group.add(head);

  const hair = new THREE.Mesh(
    new THREE.BoxGeometry(0.83, 0.2, 0.78),
    glow
  );
  hair.position.y = 2.88;
  group.add(hair);

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 1, 0.35),
      material
    );
    arm.position.set(side * 0.78, 1.35, 0);
    group.add(arm);

    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.9, 0.45),
      new THREE.MeshStandardMaterial({ color: 0x202a42 })
    );
    leg.position.set(side * 0.28, 0.45, 0);
    group.add(leg);
  }

  const aura = new THREE.PointLight(accent, 3, 7);
  aura.position.y = 2;
  group.add(aura);

  return group;
}

const a = fighter(-3, 0x1c75b9, 0x38bfff);
const b = fighter(3, 0xb84d25, 0xff8a40);

a.rotation.y = 0.35;
b.rotation.y = -0.35;

const particles = new THREE.Group();
scene.add(particles);

for (let i = 0; i < 100; i++) {
  const particle = new THREE.Mesh(
    new THREE.SphereGeometry(0.025, 6, 6),
    new THREE.MeshBasicMaterial({
      color: i % 2 ? 0x4abfff : 0x9c6bff
    })
  );

  particle.position.set(
    (Math.random() - 0.5) * 35,
    Math.random() * 12,
    (Math.random() - 0.5) * 25
  );

  particles.add(particle);
}

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  const t = clock.getElapsedTime();

  a.position.y = Math.sin(t * 1.7) * 0.08;
  b.position.y = Math.sin(t * 1.7 + 1) * 0.08;

  a.rotation.y = 0.35 + Math.sin(t * 0.5) * 0.12;
  b.rotation.y = -0.35 - Math.sin(t * 0.5) * 0.12;

  particles.children.forEach((particle, i) => {
    particle.position.y += Math.sin(t + i) * 0.0015;

    if (particle.position.y > 13) {
      particle.position.y = 0;
    }
  });

  renderer.render(scene, camera);
}

animate();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
