# Accounts and sync

One account gives a player the same progress, looks, settings and purchases on every device. Playing without one stays as it was.

## How it works

- **Sign-in:** a six-digit code from an e-mail, typed in the game. A link would open outside an installed app, which has its own storage.
- **Server:** one Vercel function on the game's own address, `api/account.ts`, with the logic in `server/accounts.ts`. Postgres (Neon) holds the data and Resend sends the mail. The tables are created on the first sign-in.
- **Session:** an httpOnly cookie. The database has only its hash.
- **Save:** one JSON document per account with a revision number. A save on top of an old revision gets 409; the game then reads, joins and tries again.
- **Joining:** `src/sync/merge.ts`, in the game. It compares three versions: the last common one, this device and the account. So games played apart add up, and a reset or a deleted rune set stays deleted. On the first sign-in there is no common version: totals take the larger side, and everything unlocked stays.
- **When:** in the main menu only: at start, after a game, when the app comes to the front or the network returns. Progress from elsewhere is never written during a game.
- **Lost answers:** `src/sync/sync.ts` explains how a round that was cut off is recognised. The tests run random games, cut-offs and waiting writes on three devices and count every game once.
- **Not synced:** sound, vibration, language and the second player's name belong to the device.
- **Limits:** one mail a minute and 5 an hour per address, 10 sign-ins an hour per network, 50 mails a day in total, 5 guesses per code.

Progress can be edited by its owner, as before: there is no leaderboard. Purchase codes travel in the save and are not checked by the account server.

## Turning it on

1. In the Vercel project of the game: Storage, add **Neon** with the region **Frankfurt**. It sets `DATABASE_URL`.
2. In **Resend**: add a mail domain, put its DNS records in place, create a key that may only send.
3. Environment variables in Vercel:

| Name | Value |
| --- | --- |
| `AUTH_SECRET` | 32 random characters or more. Changing it only cancels codes already sent |
| `RESEND_API_KEY` | the key from Resend |
| `MAIL_FROM` | `Runefall <login@your-mail-domain>` |
| `VITE_ACCOUNTS` | `1`: shows accounts in the game. Without it nothing changes for players |

4. Deploy again: `VITE_ACCOUNTS` is read when the game is built.

Locally: `VITE_ACCOUNTS=1 npm run dev`. The database lives in memory, the mail appears in the terminal and at `/tmp-mail`.

## Before opening it to everyone

- Sign in on a real iPhone (installed app) and Android.
- Read `public/privacy.html` and `public/terms.html`. The privacy page names Vercel, Neon and Resend, so change it together with them.

## Not done yet

- A pack bought from an installed iOS app may open in Safari. Signed in to both, the player gets it by sync; otherwise the code is typed by hand, as today.
- No warning mail before an account unused for two years is deleted.
