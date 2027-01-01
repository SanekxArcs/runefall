# Accounts and sync: proposal

Research and design; nothing is built. Links checked on 2027-01-01. **[V]** = read in this code or official docs, **[A]** = assumption to test.

## 1. Recommendation

Build a small API on **Cloudflare Workers + D1** (EU database). Players sign in with a **six-digit code sent by e-mail** and typed inside the game, so it works in an installed iOS app. Better Auth handles sign-in, Resend sends the mail. The server keeps one save per account; the game does the merging. Playing without an account and export codes stay.

**Cost: $0 a month** at this size. The first limit is 100 e-mails a day; after that, Cloudflare Paid at $5 a month also covers mail. Separately, and already true today: Vercel's free plan is for ["personal or non-commercial use"](https://vercel.com/legal/terms) [V], and the game sells packs (decision 1).

## 2. Options

| | iOS app sign-in | Free tier and pausing | E-mail | Lock-in | Effort |
| --- | --- | --- | --- | --- | --- |
| **Workers + D1 + Better Auth** | Typed code | [100k requests/day, 10 ms CPU](https://developers.cloudflare.com/workers/platform/pricing/); [500 MB, 7-day restore](https://developers.cloudflare.com/d1/platform/limits/); no pausing found in the docs | Resend; Cloudflare's own needs [Paid](https://developers.cloudflare.com/email-service/platform/pricing/) | Low | Medium |
| **Supabase** | Typed code | 50k users, 500 MB; [pauses after a quiet week](https://supabase.com/docs/guides/platform/free-project-pausing); [Pro from $25](https://supabase.com/pricing) | [Own SMTP](https://supabase.com/docs/guides/auth/auth-smtp): built-in is 2/hour, team only | Medium | Small |
| **Firebase** | [E-mail link](https://firebase.google.com/docs/auth/web/email-link-auth), password, Google; no typed code found | 50k users, [1 GiB](https://firebase.google.com/pricing) | [5 sign-in links/day](https://firebase.google.com/docs/auth/limits) without billing | High | Small |
| **Vercel + Neon + Better Auth** | Typed code | 1 GB, [sleeps, never pauses](https://neon.com/pricing); Vercel non-commercial only | Resend | Low | Medium |
| **Sync code, no account** | Not needed | Same Worker and D1 | None | Low | Smallest; a lost code is a lost save |

Supabase is the least work, but a small game has quiet weeks, and a paused project breaks sync until the owner resumes it. Vercel + Neon is the runner-up if Vercel Pro is bought anyway.

**Sign-in on iOS.** A home-screen app's storage is [isolated from Safari](https://webkit.org/tracking-prevention/) [V]. A typed code never leaves the app. A magic link signs in the browser instead. Passkeys should work [A: no Apple statement found], but move poorly between Apple and Android. Google needs a redirect, and reports about returning to the app are old and mixed [A]. Both are later extras.

**E-mail.** [Resend Free](https://resend.com/pricing) sends 100 a day, 3,000 a month, and needs a domain with DNS access.

**GDPR** (not legal advice). Any option with e-mail needs, under the [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng), a privacy notice, access, export and erasure, processor contracts, a short processing record, and breach reports within 72 hours. Poland also requires [terms of service](https://lexlege.pl/ustawa-o-swiadczeniu-uslug-droga-elektroniczna/art-8/). D1 can be [pinned to the EU](https://developers.cloudflare.com/d1/configuration/data-location/), only at creation; Resend [stores its data in the US](https://resend.com/docs/dashboard/domains/regions). Legal basis: contract, with no marketing [A]. A sync code avoids e-mail, though a save under an id may still be personal data.

## 3. Design

**Data.** Better Auth's tables, plus:

- `save(user_id, rev, schema, doc, updated_at)`: one JSON document, at most 64 kB; `save_old` keeps 7 daily copies.
- `purchase(user_id, code, item, status, claimed_at)`, unique per user and code.
- `claim(token_hash, user_id, expires_at)`: see section 4.

**API.**

- `/auth/*`: Better Auth.
- `GET /v1/save`: `{rev, schema, doc, purchases}`.
- `PUT /v1/save` `{baseRev, schema, doc}`: 409 if `baseRev` is old; the game then fetches, merges and retries.
- `POST /v1/purchases` `{code}`, `POST /v1/claims`, `POST /v1/claims/:token` `{code}`.
- `GET /v1/export`, `DELETE /v1/account`.

**Second device.** Settings → Account → type the e-mail → type the six digits in the same window (10 minutes, 3 tries). The game stores a session token, downloads the save, merges this device's progress into it and uploads the result. If the device last used a different account, it first asks whether to add or replace the progress. Signing out keeps progress on the device.

**Offline.** Local storage stays the source for play; a failed sync never blocks the game. Sync runs on start, after a game, in the menu, when the network returns, and when the app comes to the front. Games played just before iOS closes the app go up at the next start. Downloads are applied only in the main menu, never during a fight.

### Stats: one part per device

Adding totals counts twice; taking the larger total loses games. So counters are split into **parts**:

- Each installation has a random id and only increases **its own part**. The shown total is the sum of all parts.
- Merging keeps every part. If both sides have the same part, the higher counter wins. Repeating a sync changes nothing, and two offline devices both keep their games.
- Today's totals become a frozen part `old-<hash of the totals>`, so identical copies count once.
- **Same history:** if progress was copied by code before this change and both devices played on, their `old-` parts differ but overlap. The game asks once: "Are these the same games, copied by code?" Yes: the part with more games stays, the other is dropped, and each Saga foe keeps its larger win count. Games played on the smaller copy before the update are lost, later ones are not. No: both count.
- **Cloned phone:** if the server's copy of my part is not one I sent, I take a new id and move only my unsent games there.

### Merge rule for every key

| Key | Rule |
| --- | --- |
| `rf-stats`: games, wins, losses, `rounds`, `runes` | Sum of parts |
| best streaks; `winRunes`; `recent` | Larger; union; union, newest 20 |
| `streak`, `botStreak` | Wins since the newest loss in the merged `recent`; with no loss there, the larger of that and both stored streaks |
| `rf-campaign`: `wins` | Sum of parts per foe; a beaten foe stays beaten |
| `unlocked` + `front` | Turn `front` (a foe id) into a place on this version's ladder first, then the larger; the raw numbers of two versions don't compare |
| `bestStreak` | Larger |
| `veteran` | Yes if either says yes |
| `rf-saga-story`: `seen` | Union |
| `lost`, `hp` | Larger, per foe. They only pick which line is said, so an exact sum isn't worth keeping parts |
| `streak` + `trialSeed` | Always a pair. Same seed: longer streak. Different seeds: the run with the newer fight (first sign-in: longer streak) |
| `rf-daily`: `results` | Later date. Same date: per slot, a win on either side is a win |
| `streak` + `lastWin`, `bestStreak` | Each side is a run of days ending on `lastWin`: join runs that touch or overlap, else take the later one. Best: larger |
| `rf-achievements` | Union, earliest date |
| `rf-cosmetics-seen` | Union, after Saga and achievements; `newlyUnlocked` removes locked ones |
| `rf-learned` | Yes if either says yes |
| `rf-purchases` | Existing `mergePurchases`; kept in `purchase`, not in the document |
| `runefall-table`, `-dice`, `-bowl`, `-coin`, `-gem`, `-stone`; `runefall-speed`; `rf-name1`, `rf-rune-sets`, `rf-variant`, `rf-bot`, `rf-emotes`, `rf-tally`, `rf-tray` | Newest change per key; the account wins on first sign-in. Rune sets as a whole list, so deleted ones stay deleted |
| `runefall-sound`, `-premute`, `-muted`; `rf-haptics`; `rf-lang`; `rf-name2` | Not synced: they belong to the device |
| `rf-chunk-reload`, `runefall-duel-*` | Never synced, as in export |

A "change" is a value that differs from the last synced one, not a write: `App.tsx` rewrites names and bot level on every start [V]. Times come from device clocks; the server cuts off future ones.

**Versions.** A game that sees a newer `schema` stops syncing and asks to update. **Reset.** Stats and the Saga carry a reset number; the higher one replaces the older side on all devices, while another device's unsent games survive as a new part. Purchases are never reset. **Deletion.** Removes all rows and signs out every device; local progress stays. D1's restore history holds the data 7 more days, which the notice must say.

### Security

- D1 has no row rules: every query takes `user_id` from the session, never from the request, with tests.
- The session token sits in local storage, because the game and API are on different sites. Injected script could steal it: acceptable for dice skins. CORS allows only the game.
- **Exclude the sync keys in `isGameKey`**, or the token ends up in export and QR codes.
- Store sign-in codes hashed ([plain text is the default](https://better-auth.com/docs/plugins/email-otp)). Limits, counted in D1: per address 1 mail a minute and 5 an hour, per IP 10 an hour, 90 a day in total.
- **Tampering with progress is accepted:** there is no leaderboard. The server checks size, shape and purchases.

## 4. Purchases

The code stays the proof of purchase and works without an account.

- **Existing codes and packs bought signed out:** sent at sign-in. The server checks Stripe codes with `GET /api/purchase`, and asks again later about pending ones. Other devices receive the codes, so looks work offline.
- **Gift codes:** checked in the game as today; the server checks only the format. A forged one fools only its author.
- **Bought signed in:** the payment may return to Safari, whose storage the installed app cannot see [A]. So the game adds a random one-day `&claim=TOKEN` to the payment link, the thank-you page sends the purchase code to `/v1/claims/:token`, and the app gets the pack at its next sync. The token can only add a purchase, and the server checks the code itself, so the sites share no secret.
- **tip-jar:** carry `claim` through the form and Stripe metadata, and send the code from `/thanks`. No webhook or database. If the buyer closes the tab too early, the code is found in Stripe by hand, as today.
- **One code, several accounts:** up to 3 per paid code, then "write to me". Gift codes: no limit, as now.
- **Refunds:** lock nothing, as today; `/api/purchase` still says `paid` after one [V]. `status = 'revoked'` stops an abused code by hand.
- **Found on the way:** the game defines coin, gem and stone packs that tip-jar's `lib/items.ts` does not sell [V].

## 5. Work plan

| # | Step, each shippable alone | Files |
| --- | --- | --- |
| 1 | Parts and a tested merge function. Ship early: later code imports carry parts, so fewer "same history" cases | `src/ui/stats.ts`, `achievements.ts`, `progressIO.ts`, `src/engine/campaign.ts`, new `src/sync/merge.ts` |
| 2 | Worker: sign-in, save, export, deletion, limits | new `server/` |
| 3 | Account window and sync behind a flag; test on a real iPhone and Android | `src/sync/`, new `src/ui/Account.tsx`, `Settings.tsx`, `prefs.ts`, `App.tsx`, `src/i18n/uk.ts` |
| 4 | Purchases in the account, then on for everyone | `server/`, `purchases.ts`, `Shop.tsx` |
| 5 | Buying while signed in | tip-jar: `app/page.tsx`, `app/Purchase.tsx`, `app/api/checkout/route.ts`, `lib/order.ts`, `app/thanks/page.tsx`; game: `purchases.ts` |
| 6 | Optional: passkeys, Google | `server/`, `Account.tsx` |

**By hand:** create Cloudflare and Resend accounts and accept their data processing agreements; create D1 **with EU jurisdiction**; add Resend's DNS records on a mail subdomain; set `BETTER_AUTH_SECRET` and `RESEND_API_KEY`; publish a privacy notice and terms. The free `workers.dev` address is enough: a custom one needs [the domain on Cloudflare](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).

## 6. Decisions for the owner

| # | Question | Default |
| --- | --- | --- |
| 1 | Is the game on Vercel's free plan, and are sales fine there? | Ask Vercel; if not, Pro or move the static game to Cloudflare |
| 2 | E-mail accounts, or only a sync code? | E-mail |
| 3 | May Resend keep mail data in the US? | Yes, named in the notice |
| 4 | Accounts per paid code? | 3 |
| 5 | Lock looks after a refund? | No |
| 6 | Delete unused accounts? | After 24 months, with a warning mail |
| 7 | Own domain for the game first? | Decide before passkeys: they are tied to it |

**Not verified:** nothing was run. Test first: the typed code, payment return and passkeys in an installed iOS app; whether Better Auth fits in 10 ms CPU (if not, $5 a month); mail delivery. Have the legal points checked by a professional.
