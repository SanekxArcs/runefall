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

## Languages

The game speaks Ukrainian and English. The first visit picks Ukrainian for uk/ru/be browsers and English
otherwise; Settings → "Мова / Language" switches live (saved in `localStorage` as `rf-lang`). All UI text lives
in `src/i18n`: `uk.ts` is the source of truth, `en.ts` must have the same keys (the compiler checks it, and
`i18n.test.ts` checks placeholders and that every rune, achievement and Saga foe has text). The engine stays
language-agnostic: runes and foes are looked up by id (`src/i18n/game.ts`). The PWA manifest description and
`index.html` meta stay Ukrainian; `<html lang>` follows the chosen language at runtime.

## Hosting

- **Vercel**: import the repo, framework preset Vite. `vercel.json` is included.
- **Own PC**: `npm run build && npm run preview` and open `http://<your-pc-ip>:4173` on the other device.

Online mode needs internet for the first handshake (public PeerJS broker); after that the game data goes
directly between the two browsers. If the two networks can't reach each other (mobile data, strict routers),
the guest falls back to a relay over a public MQTT broker (HiveMQ, with EMQX and Mosquitto as backups).
Add `?relay` to the address to force the relay for testing. Hotseat mode works fully offline.

Offline (PWA): the service worker precaches the app shell, the 3D table and the sound effects, so hotseat and
bot games (and the Saga) work offline after the first visit. The online-only libraries (PeerJS, MQTT, QR code
and QR scanner, chunks `assets/net-*.js` and `assets/qr-*.js`, see `vite.config.ts`) are not precached and load
from the network when online play starts. A new deploy activates at once (`skipWaiting` + `clientsClaim`); a tab
that still asks for an old chunk gets a 404 (the SPA rewrite skips `/assets/`) and reloads once.

## Structure

- `src/engine` – pure rules (`apply(state, action)`), dice and rune data, tests
- `src/net` – host/guest link (PeerJS, MQTT relay fallback); the host is authoritative and sends state to the guest
- `src/three` – the 3D table (three.js): dice physics (cannon-es), bowls, emerald gems, gold token stacks, rune tablets, battle animations
  - `paint.ts` paints materials at runtime (noise, normal maps, the plait ornament), `props.ts` builds what lies on the
    table (bowls, rune stones, gems, the woven band, reflections), `HeroScene.ts` is the live table behind the menu
- `src/ui` – HUD and screens over the 3D table, cards, procedural sounds
- `src/i18n` – Ukrainian and English dictionaries, `t()` / plural helpers, `useLang()`

Dice are thrown with real physics: the rolling player's browser simulates the throw, the face that ends on top is the
result, and dice that land cocked or stacked get flipped again. The recorded throw is sent with the action, so both
players see the same roll. In hotseat the table turns to whoever is acting; online each player keeps their own side.
The camera zooms in on the bowl while someone rolls and on the kept dice while runes are chosen.
