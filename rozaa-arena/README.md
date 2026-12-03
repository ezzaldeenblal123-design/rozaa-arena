# ROZAA ARENA
Online multiplayer laser FPS (three.js + Node.js WebSocket server).

## Run locally
    npm install
    npm start
Open http://localhost:3000 — one player presses CREATE ROOM (gets a number code),
friends type the same number and press JOIN ROOM. Up to 16 players per room.

## Weapons
1 Laser Pistol, 2 Rapid Blaster, 3 Shotgun, 4 Sniper, 5 Grenade, 6 Burst Rifle,
7 RPG (one-hit kill, unlocked by the secret code in the menu). Health packs (red cross) heal +40.

## Put it online (Google Cloud Run, service name "rozaa")
    gcloud run deploy rozaa --source . --allow-unauthenticated --region me-central1 --session-affinity --max-instances 1
Keep max-instances at 1 so everyone in a room lands on the same server.
(Any Node host works too: Render, Railway, Glitch...)

## Note
Hits are decided by the shooter's browser (simple and fast, but not cheat-proof).
