# Runefall

Two-player Norse dice duel for the browser: bone dice, rune powers, 15 health stones.
Play on one screen (hotseat) or online peer-to-peer (WebRTC via PeerJS).

![Main menu: a live 3D table](docs/screenshots/after/desk-01-menu.webp)

## Screenshots

<p>
  <img src="docs/screenshots/after/phone-01-menu.webp" width="24%" alt="Main menu">
  <img src="docs/screenshots/after/phone-03-bot.webp" width="24%" alt="Game against the bot: setup">
  <img src="docs/screenshots/after/phone-07-draft.webp" width="24%" alt="Picking three runes">
  <img src="docs/screenshots/after/phone-10b-kept.webp" width="24%" alt="Keeping dice in the tray">
</p>
<p>
  <img src="docs/screenshots/after/phone-12-picked.webp" width="24%" alt="Choosing a rune for the round">
  <img src="docs/screenshots/after/phone-13-reveal.webp" width="24%" alt="Runes revealed">
  <img src="docs/screenshots/after/phone-14-battle.webp" width="24%" alt="Battle">
  <img src="docs/screenshots/after/phone-17-win.webp" width="24%" alt="Victory">
</p>
<p>
  <img src="docs/screenshots/after/desk-10b-kept.webp" width="49%" alt="A throw on desktop">
  <img src="docs/screenshots/after/desk-13-reveal.webp" width="49%" alt="Runes revealed on desktop">
</p>

<details>
<summary>Before and after the visual and UI rework</summary>

![Menus on a phone](docs/screenshots/compare-phone-menus.webp)
![A match on a phone](docs/screenshots/compare-phone-match.webp)
![Desktop](docs/screenshots/compare-desktop.webp)
![Landscape phone](docs/screenshots/compare-landscape.webp)
![The 3D table on a phone](docs/screenshots/3d-round/compare-phone.webp)
![The 3D table on desktop](docs/screenshots/3d-round/compare-desktop.webp)

</details>

Every screen in three sizes (`phone`, `land`, `desk`) is in [`docs/screenshots/`](docs/screenshots/): `before/` and `after/`.

## Controls

- **Throw**: the button, a tap on your bowl, Space, or A on a gamepad.
- **Keep dice**: tap them in the bowl or in the tray, or slide along the tray to take several. Keys: 1-6, arrows.
- **Look around**: drag the table; tap a player's plate for a close-up, double-tap to reset.
- **Sheets** (settings, rules, rune picker) on phones: pull down to close.

- **Back** (Android button or gesture, browser Back): closes the open window, goes one screen back, asks before leaving
  a match. At the menu the installed app asks first, and a second Back closes it.

New to the game? "Як грати" in the main menu is a guided match: picking runes, throwing, keeping dice, casting a rune
and the battle, then play on or go back to the menu.

## Saga

27 foes in six chapters, with a story: whose is the second dice bowl, and why has everybody forgotten? Scenes play once
between the fights, can always be skipped and read again on the Saga screen; a rematch never waits for them. The plot,
the cast and the rules for its texts are in [`docs/saga.md`](docs/saga.md) (spoilers). Foes, runes and health are in
`src/engine/campaign.ts`; after changing them run `node scripts/saga-odds.mjs` to measure the win rates.

## Run

```bash
npm install
npm run dev        # http://localhost:5180, also reachable on your LAN (--host)
npm test           # rules engine tests
npm run build      # static build in dist/
```

## Language

The game speaks Ukrainian, English and Polish. It starts in the browser's language (English when it knows none of them);
the choice is in the settings and is remembered on the device. Whoever played before there was a choice keeps Ukrainian.

All text lives in `src/i18n`: `uk.ts` is the original and decides the keys, `en.ts` and `pl.ts` must have every one of them
(the Saga is in `*-saga.ts`). Ukrainian is in the main bundle, the others load when needed. Runes and foes are looked up by
id (`game.ts`), so the engine stays language-agnostic, and two players online may use different languages.
`dictionaries.test.ts` checks keys, placeholders, plural forms and typography. To add a language: a dictionary, its name and
loader in `index.ts`, plural rule, quotation marks and date locale.

## Looks and paid packs

Tables, dice, bowls, life stones, rune stones and toss coins only change how the game looks. All of them can be earned
(Saga foes and achievements, `src/ui/cosmetics.ts`); one-time packs open one kind ($5 each) or everything that can be
earned, all six kinds ($10). The supporter set ($5) is a table, dice and a bowl that are only sold; their moving light is `src/three/aurora.ts`.

![The dice bowls](docs/screenshots/bowls/all.webp)

![The supporter set in a match](docs/screenshots/bowls/support-match.webp)

- Payments and tips live on a separate site, [pay.o-d.dev](https://pay.o-d.dev). The game only links to it and checks the
  purchase code it gets back in `/#unlock=CODE` (`src/ui/purchases.ts`, windows in `src/ui/Shop.tsx`).
- Gift codes (`src/ui/gifts.ts`) open packs without a payment; only their hashes are in the repository. New ones:
  `node scripts/gift-codes.mjs c 3`.
- Purchases are kept in `rf-purchases`: a progress export carries them, and an import or a reset never removes them.
- `ON_SALE` in `src/ui/purchases.ts` says pack by pack what the payment site can sell. A pack that is off is offered
  nowhere; owners keep their looks. All are on now. `VITE_PAY_URL` turns every pack on.
- To test against a local copy of the payment site: `VITE_PAY_URL=http://localhost:3210 npm run dev`.
- Accounts (optional, off until `VITE_ACCOUNTS=1`) keep progress and purchases the same on every device: [docs/accounts.md](docs/accounts.md).
- Every bowl has the same inside, which matches the physics walls (`src/three/bowls.ts`), so a look never changes a throw.
- Coins share one size (`src/three/coins.ts`), life stones one place in the pile (`src/three/gems.ts`), rune stones one
  footprint (`src/three/stones.ts`); `looks.test.ts` checks that and that every rune stands out on every stone.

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
from the network when online play starts. A new deploy activates at once (`skipWaiting` + `clientsClaim`),
and `src/update.ts` restarts an open app on it as soon as the main menu is up with no window open; it checks again whenever
the app comes to the front. Settings → "Про гру" shows the version and can reload the game's files by hand. A tab
that still asks for an old chunk gets a 404 (the SPA rewrite skips `/assets/`) and reloads once.

## Structure

- `src/engine` – pure rules (`apply(state, action)`), dice and rune data, tests
- `src/net` – host/guest link (PeerJS, MQTT relay fallback); the host is authoritative and sends state to the guest
- `src/three` – the 3D table (three.js): dice physics (cannon-es), bowls, life stones, gold token stacks, rune stones, battle animations
  - `layout.ts` says where everything lies on the table; `tossCoin.ts` is the coin toss that opens a game on that same table,
    and the coin that stays on the winner's side
  - `paint.ts` paints materials at runtime (noise, normal maps, the plait ornament), `relief.ts` turns silhouettes into relief.
    `bowls.ts`, `coins.ts` with `coinArt.ts`, `gems.ts` and `stones.ts` build the looks; each `*Looks.ts` holds their
    colours and previews. `props.ts` is what else lies on the table (the woven band, reflections), `HeroScene.ts` is the live
    table behind the menu; each menu step moves its camera
- `src/ui` – HUD and screens over the 3D table, cards, sounds; `transitions.tsx` holds the motion helpers (sheets, exits,
  FLIP), `DiceTray.tsx` the dice in the action panel. `src/feel.css` and `src/hall.css` load last and win
  - `Coach.tsx` and `lesson.ts` are the training match (what to say and when), `back.ts` the Back button, `leave.ts` what
    leaving a game costs, `campaignEnd.ts` what the end of a campaign fight says and offers, `playback.ts` what a battle
    beat shows, `About.tsx` the about window with links, sharing and updates
  - the Saga: `Campaign.tsx` (the journey), `story.ts` (which scenes play when, what was read), `StoryScene.tsx` (the
    pages), `sagaArt.ts` (the pictures, painted on a canvas at runtime)
- `src/i18n` – the dictionaries (uk, en, pl), `t()` / plural helpers, `setLang()`, `useLang()`

Dice are thrown with real physics: the rolling player's browser simulates the throw, the face that ends on top is the
result, and dice that land cocked or stacked get flipped again. The recorded throw is sent with the action, so both
players see the same roll. In hotseat the table turns to whoever is acting; online each player keeps their own side,
and each side wears the looks its owner picked (sent once on joining and again on a change).
The camera zooms in on the bowl while someone rolls and on the kept dice while runes are chosen.
