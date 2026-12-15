# Sorcerer Showdown — Browser Edition (starter)

This is the first browser foundation for your Ursina game: a Three.js 3D landing scene, Google sign-in wiring, and a Socket.IO lobby server with public/private rooms.

## Requirements
- Node.js 20 or newer
- A Firebase project (free Spark plan is enough to start)

## 1. Install and run
Open this folder in VS Code. In its terminal:

```bash
npm install
```

Copy `.env.example` to `.env`, fill in your Firebase web-app settings, then run:

```bash
npm start
```

Open http://localhost:5173 in Chrome. The lobby server runs on port 3000 and Vite proxies Socket.IO to it.

## 2. Configure Google sign-in
1. Open https://console.firebase.google.com/ and create a project named Sorcerer Showdown.
2. In Authentication > Sign-in method, enable **Google**.
3. In Project settings > General, add a **Web app**.
4. Copy its config values into `.env` (the four `VITE_FIREBASE_...` values).
5. In Authentication > Settings > Authorized domains, ensure `localhost` is listed for local testing.

Do not share private service-account keys or passwords. The browser config is intended to be public, but secure server-side token verification must be added before a public launch.

## Current prototype status
- Three.js animated 3D scene and character silhouettes.
- Google popup sign-in (after Firebase setup).
- Public lobby listing, quick play, private room creation and room-code joining.
- Lobby membership and owner-only start notification.

## Not implemented yet (next stages)
- Server-side Firebase ID-token verification and persistent player profiles.
- Database-backed friend requests, accept/decline, online status and invitations.
- Actual networked combat simulation, character selection synchronization, hit validation and anti-cheat.
- Production deployment, HTTPS, rate limits, moderation and privacy controls.

The current room server is a development prototype: it trusts the player identity sent by the browser. Do not expose it as a public production game until server-side authentication and validation are implemented.
