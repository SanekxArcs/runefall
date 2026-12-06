# Runefall

Two-player Norse dice duel for the browser: bone dice, rune powers, 15 health stones.
Play on one screen (hotseat) or online peer-to-peer (WebRTC via PeerJS).

## Run

```bash
npm install
npm run dev        # http://localhost:5180, also reachable on your LAN (--host)
npm test           # rules engine tests
npm run build      # static build in dist/
```

## Hosting

- **Vercel**: import the repo, framework preset Vite. `vercel.json` is included.
- **Own PC**: `npm run build && npm run preview` and open `http://<your-pc-ip>:4173` on the other device.

Online mode needs internet for the first handshake (public PeerJS broker); after that the game data goes
directly between the two browsers. Hotseat mode works fully offline.

## Structure

- `src/engine` – pure rules (`apply(state, action)`), dice and rune data, tests
- `src/net` – PeerJS host/guest link; the host is authoritative and sends state to the guest
- `src/ui` – board, CSS 3D dice, effects, procedural sounds
