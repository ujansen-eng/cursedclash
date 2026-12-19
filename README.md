
# Sorcerer Showdown — Browser Edition

A browser arena prototype for the Hexbound project, built with Three.js, Vite, Socket.IO, and Firebase.

## Features

- Animated Three.js arena with three selectable fighters.
- Google sign-in and sign-out.
- Signed-in profiles save a display name and selected fighter in Firestore. The saved fighter is restored on the next visit, and Firebase keeps the sign-in session in the browser.
- Public and private lobby controls backed by the Socket.IO server.
- Solo combat against a CPU opponent with the three selectable fighters.
- Public and private lobbies can hold up to 10 players. A solo lobby can enter the arena immediately with a stationary 250 HP training dummy; the dummy does not fight back.
- An original neon-lit urban district map for the solo arena.

Friends lists and fighter-specific multiplayer abilities are planned features. Multiplayer matches synchronize basic movement and attacks. Guests can play without signing in, but guest selections are kept only in that browser.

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
