import * as THREE from 'three';
import { io } from 'socket.io-client';
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'firebase/auth';
import './style.css';

// Add your Firebase web-app configuration in .env (see .env.example).
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};
let auth = null;
let currentUser = null;
if (Object.values(firebaseConfig).every(Boolean)) {
  auth = getAuth(initializeApp(firebaseConfig));
  onAuthStateChanged(auth, user => {
    currentUser = user;
    document.querySelector('#account-status').textContent = user ? user.displayName : 'Not signed in';
    document.querySelector('#auth-button').textContent = user ? 'Sign out' : 'Sign in with Google';
    if (user) socket.emit('profile:hello', { uid: user.uid, name: user.displayName || 'Player' });
  });
} else {
  document.querySelector('#account-status').textContent = 'Firebase setup needed';
  document.querySelector('#auth-button').title = 'Configure Firebase first (see README)';
}

const socket = io({ autoConnect: true });
const $ = s => document.querySelector(s);
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $('#toast').classList.remove('show'), 2600);
}
function requireLogin() {
  if (!currentUser) { toast('Sign in with Google first. Configure Firebase using README.md.'); return false; }
  return true;
}
$('#auth-button').onclick = async () => {
  if (!auth) return toast('Firebase is not configured yet. Follow README.md.');
  try {
    if (currentUser) await signOut(auth);
    else await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (e) { toast(e.message || 'Google sign-in failed'); }
};

socket.on('connect', () => { $('#connection-state').innerHTML = '<i class="ok"></i> Connected'; socket.emit('lobbies:list'); });
socket.on('disconnect', () => { $('#connection-state').innerHTML = '<i class="bad"></i> Disconnected'; });
socket.on('lobbies:update', rooms => {
  const list = $('#lobby-list');
  if (!rooms.length) { list.innerHTML = '<div class="empty">No public rooms yet. Create one and be the first!</div>'; return; }
  list.innerHTML = rooms.map(r => `<div class="lobby-row"><div><b>${escapeHtml(r.name)}</b><small>${r.players}/${r.maxPlayers} PLAYERS · PUBLIC</small></div><button class="join-lobby" data-id="${escapeHtml(r.id)}">JOIN</button></div>`).join('');
  list.querySelectorAll('button').forEach(b => b.onclick = () => joinRoom(b.dataset.id));
});
socket.on('room:joined', room => {
  toast(`Joined ${room.name}`);
  if (room.isPrivate) showRoom(room.code, room.members);
});
socket.on('room:error', message => toast(message));
socket.on('room:members', members => $('#room-members').textContent = members.map(m => m.name).join(' · '));
socket.on('match:started', () => toast('Match starting! Multiplayer combat is the next development stage.'));
socket.on('friend:notice', message => toast(message));

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function joinRoom(id) { if (!requireLogin()) return; socket.emit('room:join-public', { id, player: playerInfo() }); }
function playerInfo() { return { uid: currentUser.uid, name: currentUser.displayName || 'Player' }; }
function showRoom(code, members=[]) { $('#created-code').textContent = code; $('#room-members').textContent = members.map(m=>m.name).join(' · '); $('#room-modal').classList.remove('hidden'); }
$('#quick-play').onclick = () => { if (!requireLogin()) return; socket.emit('room:quick-play', { player: playerInfo() }); };
$('#create-private').onclick = () => { if (!requireLogin()) return; socket.emit('room:create-private', { player: playerInfo() }); };
$('#join-private').onclick = () => { if (!requireLogin()) return; socket.emit('room:join-private', { code: $('#room-code').value.trim().toUpperCase(), player: playerInfo() }); };
$('#refresh').onclick = () => socket.emit('lobbies:list');
$('#close-modal').onclick = () => $('#room-modal').classList.add('hidden');
$('#copy-code').onclick = async () => { await navigator.clipboard.writeText($('#created-code').textContent); toast('Room code copied'); };
$('#start-match').onclick = () => socket.emit('room:start');
$('#add-friend').onclick = () => {
  if (!requireLogin()) return;
  const name = $('#friend-name').value.trim();
  if (!name) return toast('Enter a username first');
  socket.emit('friend:request', { targetName: name, player: playerInfo() });
};
document.querySelectorAll('.tab').forEach(tab => tab.onclick = () => {
  document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('selected',t===tab));
  $('#public-view').classList.toggle('hidden',tab.dataset.tab!=='public');
  $('#private-view').classList.toggle('hidden',tab.dataset.tab!=='private');
});

// Three.js atmospheric animated arena backdrop.
const host = $('#scene');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x090d19);
scene.fog = new THREE.FogExp2(0x090d19, 0.035);
const camera = new THREE.PerspectiveCamera(48, innerWidth/innerHeight, .1, 100);
camera.position.set(0, 7, 17);
const renderer = new THREE.WebGLRenderer({ antialias:true, alpha:true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
host.appendChild(renderer.domElement);
scene.add(new THREE.HemisphereLight(0x91aaff, 0x171326, 2));
const key = new THREE.DirectionalLight(0x9dbaff, 2.5); key.position.set(5,10,5); scene.add(key);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(80,80), new THREE.MeshStandardMaterial({color:0x101a2b, roughness:.85}));
floor.rotation.x=-Math.PI/2; floor.position.y=-.05; scene.add(floor);
const grid = new THREE.GridHelper(70,50,0x24456c,0x172b47); grid.position.y=.005; scene.add(grid);
function fighter(x, color, accent) {
  const g = new THREE.Group(); g.position.x=x; scene.add(g);
  const mat = new THREE.MeshStandardMaterial({color, roughness:.55, metalness:.15});
  const glow = new THREE.MeshStandardMaterial({color:accent, emissive:accent, emissiveIntensity:1.4});
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.1,1.35,.65),mat); body.position.y=1.35; g.add(body);
  const head = new THREE.Mesh(new THREE.BoxGeometry(.75,.75,.7),new THREE.MeshStandardMaterial({color:0xe8cba8})); head.position.y=2.45; g.add(head);
  const hair = new THREE.Mesh(new THREE.BoxGeometry(.83,.2,.78),glow); hair.position.y=2.88; g.add(hair);
  for (const side of [-1,1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(.32,1,.35),mat); arm.position.set(side*.78,1.35,0); g.add(arm);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(.4,.9,.45),new THREE.MeshStandardMaterial({color:0x202a42})); leg.position.set(side*.28,.45,0); g.add(leg);
  }
  const aura = new THREE.PointLight(accent,3,7); aura.position.y=2; g.add(aura);
  return g;
}
const a = fighter(-3,0x1c75b9,0x38bfff), b=fighter(3,0xb84d25,0xff8a40);
a.rotation.y=.35; b.rotation.y=-.35;
const particles = new THREE.Group(); scene.add(particles);
for(let i=0;i<100;i++){const p=new THREE.Mesh(new THREE.SphereGeometry(.025,6,6),new THREE.MeshBasicMaterial({color:i%2?0x4abfff:0x9c6bff}));p.position.set((Math.random()-.5)*35,Math.random()*12,(Math.random()-.5)*25);particles.add(p);}
const clock = new THREE.Clock();
function animate(){requestAnimationFrame(animate);const t=clock.getElapsedTime();a.position.y=Math.sin(t*1.7)*.08;b.position.y=Math.sin(t*1.7+1)*.08;a.rotation.y=.35+Math.sin(t*.5)*.12;b.rotation.y=-.35-Math.sin(t*.5)*.12;particles.children.forEach((p,i)=>{p.position.y+=Math.sin(t+i)*.0015;if(p.position.y>13)p.position.y=0;});renderer.render(scene,camera);}
animate();
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
