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
directly between the two browsers. If the two networks can't reach each other (mobile data, strict routers),
the guest falls back to a relay over a public MQTT broker (HiveMQ, with EMQX and Mosquitto as backups).
Add `?relay` to the address to force the relay for testing. Hotseat mode works fully offline.

## Structure

- `src/engine` – pure rules (`apply(state, action)`), dice and rune data, tests
- `src/net` – host/guest link (PeerJS, MQTT relay fallback); the host is authoritative and sends state to the guest
- `src/three` – the 3D table (three.js): dice physics (cannon-es), bowls, emerald gems, gold token stacks, rune tablets, battle animations
- `src/ui` – HUD and screens over the 3D table, cards, procedural sounds

Dice are thrown with real physics: the rolling player's browser simulates the throw, the face that ends on top is the
result, and dice that land cocked or stacked get flipped again. The recorded throw is sent with the action, so both
players see the same roll. In hotseat the table turns to whoever is acting; online each player keeps their own side.
The camera zooms in on the bowl while someone rolls and on the kept dice while runes are chosen.
