
# Sorcerer Showdown — Browser Edition

A browser arena prototype for the Hexbound project, built with Three.js, Vite, Socket.IO, and Firebase.

## Features

- Animated Three.js arena with three selectable fighters.
- Google sign-in and sign-out.
- Signed-in profiles save a display name and selected fighter in Firestore. The saved fighter is restored on the next visit, and Firebase keeps the sign-in session in the browser.
- Public and private lobby controls backed by the Socket.IO server.
- Solo combat against a CPU opponent with the three selectable fighters.
- Public and private free-for-all arenas hold up to 10 players and start immediately. A stationary 250 HP training dummy appears in every arena and automatically resets after being defeated.
- Defeated players can press R or use the on-screen respawn button; characters collapse while down, and the solo CPU returns after a short delay.
- The solo arena has roughly 10 times the original playable area, and Shift Lock provides pointer-locked, camera-relative movement. The compact fight HUD shows your health and Evasive/Ultimate meters.
- Solo and multiplayer combat include stunned M1 hits, a steerable Q dash, charge-based Evasive, blocking, and G-activated ultimates. The meters fill from damage dealt or received; they do not track kills.
- Void Mage's ultimate stuns nearby opponents for 14 seconds and improves his skills; Brawler's original slash-domain can be mitigated by blocking; Gambler has a 30% Jackpot chance for 60 seconds of invulnerability and increased damage.
- An original neon-lit urban district map.

Friends lists are a planned feature. Multiplayer matches synchronize movement, combat, meters, and ultimates. Guests can play without signing in, but guest selections are kept only in that browser.

## Combat controls

- **Left mouse button**: basic attack in multiplayer; **J** also works in solo.
- **1–4**: fighter skills.
- **Brawler 3 — Overdrive Hit**: the original hit remains the first press. After it connects, press 3 again during the timing window to trigger Black Flash. Rear hits can chain up to four times, with the fourth dealing 200 damage; a front hit is a stronger knockback finisher.
- **F**: hold to block.
- **Q**: forward dash attack; hold **S+Q** for a backward dash. While Shift Lock is active, move the mouse to steer during the dash.
- **Q+A** or **Q+D** while stunned: consume an Evasive charge to escape.
- **G**: activate the Ultimate when its meter is full.
- Evasive charges are earned by landing hits or taking damage. Ultimate meter is earned from damage dealt or taken and is tuned around several opponents' worth of combat.

## Run locally

Requires Node.js 20 or newer.

1. Run npm install in the project folder.
2. Copy .env.example to .env and fill in the four Firebase web app values: VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, and VITE_FIREBASE_APP_ID.
3. Run npm start, then open http://localhost:5173.

Never commit your local .env file or Firebase service-account credentials.

## Firebase setup

1. In Firebase Authentication, enable the Google provider.
2. In Authentication settings, authorize localhost and the production host cursedclash.vercel.app.
3. Create a Firestore database. The site stores each signed-in player's display name, selected fighter, and timestamps in profiles/{uid}.
4. Deploy the owner-only profile rules from this repository with:

       npx firebase-tools deploy --only firestore:rules --project hexbound-1b361

For Vercel, set the same four VITE_FIREBASE_... values as project environment variables and redeploy.

## Prototype limits

Friends lists, invitations, persistent match progress, and networked combat are not implemented yet. The lobby server currently trusts player identity sent by the browser; add server-side Firebase token verification before treating multiplayer identity as secure.
