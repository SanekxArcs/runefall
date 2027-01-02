// Accounts: sign-in with a six-digit code sent by e-mail, and one saved document per account.
// Runs as a Vercel function (api/account.ts) on the game's own address, so the session is an
// httpOnly cookie that no script can read. The game does all the joining of saves (src/sync);
// the server only keeps the last one and refuses a save made on top of an old revision.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { MAIL, type MailLang } from './mail.js';

export interface Db {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
}
export interface Deps {
  db: Db;
  /** Signs codes and hides addresses in the limits table. */
  secret: string;
  send(to: string, subject: string, text: string): Promise<void>;
  /** E-mails a day, for everyone together (the free plan of the mail service allows 100). */
  mailsADay: number;
}

const CODE_MINUTES = 10;
const CODE_TRIES = 5;
const SESSION_DAYS = 400;
const MAX_BODY = 100_000;
const COOKIE = '__Host-rf-session';

export const SCHEMA = [
  `create table if not exists rf_user (id uuid primary key default gen_random_uuid(), email text not null unique, created_at timestamptz not null default now(), seen_at timestamptz not null default now())`,
  `create table if not exists rf_code (email text primary key, hash text not null, tries int not null default 0, expires_at timestamptz not null)`,
  `create table if not exists rf_session (hash text primary key, user_id uuid not null references rf_user(id) on delete cascade, seen_at timestamptz not null default now())`,
  `create index if not exists rf_session_user on rf_session(user_id)`,
  `create table if not exists rf_save (user_id uuid primary key references rf_user(id) on delete cascade, rev int not null, doc text not null, updated_at timestamptz not null default now())`,
  `create table if not exists rf_hit (key text not null, at timestamptz not null default now())`,
  `create index if not exists rf_hit_key on rf_hit(key, at)`,
];

const reply = (status: number, body: unknown, cookie?: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cookie ? { 'Set-Cookie': cookie } : {}) },
  });
const cookieFor = (token: string, seconds = SESSION_DAYS * 86400) => `${COOKIE}=${token}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export const normalEmail = (x: unknown): string | null => {
  const s = typeof x === 'string' ? x.trim().toLowerCase() : '';
  return s.length <= 254 && /^[^\s@<>"(),;:\\]{1,64}@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(s) ? s : null;
};

/** The saved document: known shape, text values under the game's own keys. */
export function validDoc(x: unknown): boolean {
  const o = x as { v?: unknown; data?: unknown; puts?: unknown } | null;
  const texts = (r: unknown, key: RegExp, max: number) =>
    !!r && typeof r === 'object' && !Array.isArray(r) && Object.keys(r).length <= max && Object.entries(r).every(([k, v]) => key.test(k) && typeof v === 'string');
  return !!o && typeof o === 'object' && Number.isInteger(o.v) && texts(o.data, /^(rf|runefall)-[a-z0-9-]{1,40}$/, 80) && texts(o.puts, /^[a-z0-9]{8,40}$/, 200);
}

async function body(req: Request): Promise<Record<string, unknown> | null> {
  const raw = await req.text();
  if (raw.length > MAX_BODY) return null;
  try {
    const o = JSON.parse(raw) as unknown;
    return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Changes are taken only from the game's own pages. */
function ownPage(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).host === (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? new URL(req.url).host);
  } catch {
    return false;
  }
}

export function accounts(d: Deps) {
  const hide = (s: string) => createHmac('sha256', d.secret).update(s).digest('hex');
  let ready: Promise<void> | undefined;
  const prepare = () =>
    (ready ??= (async () => {
      for (const sql of SCHEMA) await d.db.query(sql);
    })().catch((e) => {
      ready = undefined;
      throw e;
    }));

  /** Books one try under `key`; false when there were `max` in the last `minutes` already. */
  const allow = async (key: string, max: number, minutes: number) => {
    const [{ n }] = await d.db.query<{ n: number }>(
      `select count(*)::int as n from rf_hit where key = $1 and at > now() - make_interval(mins => $2)`,
      [key, minutes],
    );
    if (n >= max) return false;
    await d.db.query(`insert into rf_hit(key) values ($1)`, [key]);
    return true;
  };
  const ipKey = (req: Request) => hide(`ip ${req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? '?'}`);

  const tokenOf = (req: Request) => new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`).exec(req.headers.get('cookie') ?? '')?.[1];
  const sessionOf = async (req: Request) => {
    const token = tokenOf(req);
    if (!token) return null;
    const [s] = await d.db.query<{ id: string; email: string; stale: boolean }>(
      `select u.id, u.email, s.seen_at < now() - interval '1 day' as stale from rf_session s join rf_user u on u.id = s.user_id
       where s.hash = $1 and s.seen_at > now() - make_interval(days => $2)`,
      [sha(token), SESSION_DAYS],
    );
    return s ? { ...s, token } : null;
  };

  /** Old codes, tries and sessions, and accounts nobody has opened for two years. */
  const tidy = async () => {
    await d.db.query(`delete from rf_code where expires_at < now()`);
    await d.db.query(`delete from rf_hit where at < now() - interval '1 day'`);
    await d.db.query(`delete from rf_session where seen_at < now() - make_interval(days => $1)`, [SESSION_DAYS]);
    await d.db.query(`delete from rf_user where seen_at < now() - interval '2 years'`);
  };

  async function login(req: Request) {
    const b = await body(req);
    const email = normalEmail(b?.email);
    if (!email) return reply(400, { error: 'email' });
    await prepare();
    await tidy();
    const to = hide(`mail ${email}`);
    if (!(await allow(`${ipKey(req)} login`, 10, 60)) || !(await allow(`${to} minute`, 1, 1)) || !(await allow(`${to} hour`, 5, 60)))
      return reply(429, { error: 'wait' });
    if (!(await allow('mails', d.mailsADay, 1440))) return reply(503, { error: 'mail' });
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    await d.db.query(
      `insert into rf_code(email, hash, expires_at) values ($1, $2, now() + make_interval(mins => $3))
       on conflict (email) do update set hash = excluded.hash, tries = 0, expires_at = excluded.expires_at`,
      [email, hide(`code ${email} ${code}`), CODE_MINUTES],
    );
    const lang: MailLang = b?.lang === 'uk' || b?.lang === 'pl' ? b.lang : 'en';
    try {
      await d.send(email, MAIL[lang].subject(code), MAIL[lang].text(code, CODE_MINUTES));
    } catch (e) {
      console.error('Could not send a sign-in code:', e instanceof Error ? e.message : e);
      return reply(503, { error: 'mail' });
    }
    return reply(200, { ok: true });
  }

  async function verify(req: Request) {
    const b = await body(req);
    const email = normalEmail(b?.email);
    const code = typeof b?.code === 'string' ? b.code.replace(/\D/g, '') : '';
    if (!email || code.length !== 6) return reply(400, { error: 'code' });
    await prepare();
    if (!(await allow(`${ipKey(req)} verify`, 30, 60))) return reply(429, { error: 'wait' });
    // the try is booked in the same statement that reads the code: guesses sent at once all count
    const [row] = await d.db.query<{ hash: string }>(
      `update rf_code set tries = tries + 1 where email = $1 and expires_at > now() and tries < $2 returning hash`,
      [email, CODE_TRIES],
    );
    const mine = hide(`code ${email} ${code}`);
    if (!row || !timingSafeEqual(Buffer.from(row.hash), Buffer.from(mine))) return reply(400, { error: 'code' });
    // a code works once, even when two requests bring it at the same time
    const used = await d.db.query(`delete from rf_code where email = $1 and hash = $2 returning email`, [email, mine]);
    if (!used.length) return reply(400, { error: 'code' });
    const [user] = await d.db.query<{ id: string }>(
      `insert into rf_user(email) values ($1) on conflict (email) do update set seen_at = now() returning id`,
      [email],
    );
    const token = randomBytes(32).toString('base64url');
    await d.db.query(`insert into rf_session(hash, user_id) values ($1, $2)`, [sha(token), user.id]);
    const [{ n }] = await d.db.query<{ n: number }>(`select count(*)::int as n from rf_save where user_id = $1`, [user.id]);
    return reply(200, { user: user.id, email, hasSave: n > 0 }, cookieFor(token));
  }

  async function read(req: Request) {
    const s = await sessionOf(req);
    if (!s) return reply(401, { error: 'signedOut' });
    if (s.stale) {
      // also here: what the privacy page says is deleted must go even when nobody new signs in
      await tidy();
      await d.db.query(`update rf_session set seen_at = now() where hash = $1`, [sha(s.token)]);
      await d.db.query(`update rf_user set seen_at = now() where id = $1`, [s.id]);
    }
    const [save] = await d.db.query<{ rev: number; doc: string }>(`select rev, doc from rf_save where user_id = $1`, [s.id]);
    return reply(200, { user: s.id, email: s.email, rev: save?.rev ?? 0, doc: save ? JSON.parse(save.doc) : null }, s.stale ? cookieFor(s.token) : undefined);
  }

  async function write(req: Request) {
    const s = await sessionOf(req);
    if (!s) return reply(401, { error: 'signedOut' });
    const b = await body(req);
    if (!b) return reply(413, { error: 'save' });
    // the page may still believe in the account it was signed in to before
    if (b.user !== s.id) return reply(401, { error: 'signedOut' });
    if (!Number.isInteger(b.rev) || !validDoc(b.doc)) return reply(400, { error: 'save' });
    const [done] = await d.db.query<{ rev: number }>(
      `insert into rf_save(user_id, rev, doc) values ($1, 1, $3)
       on conflict (user_id) do update set rev = rf_save.rev + 1, doc = excluded.doc, updated_at = now() where rf_save.rev = $2
       returning rev`,
      [s.id, b.rev, JSON.stringify(b.doc)],
    );
    return done ? reply(200, { rev: done.rev }) : reply(409, { error: 'conflict' });
  }

  async function logout(req: Request) {
    const token = tokenOf(req);
    if (token) await d.db.query(`delete from rf_session where hash = $1`, [sha(token)]);
    return reply(200, { ok: true }, cookieFor('', 0));
  }

  async function remove(req: Request) {
    const s = await sessionOf(req);
    if (!s) return reply(401, { error: 'signedOut' });
    await d.db.query(`delete from rf_code where email = $1`, [s.email]);
    await d.db.query(`delete from rf_user where id = $1`, [s.id]);
    return reply(200, { ok: true }, cookieFor('', 0));
  }

  const routes: Record<string, (req: Request) => Promise<Response>> = {
    'POST login': login,
    'POST verify': verify,
    'POST logout': logout,
    'GET save': read,
    'PUT save': write,
    'DELETE account': remove,
  };
  return async (req: Request): Promise<Response> => {
    const what = new URL(req.url, 'http://x').searchParams.get('do');
    const route = routes[`${req.method} ${what}`];
    if (!route) return reply(404, { error: 'unknown' });
    if (req.method !== 'GET' && !ownPage(req)) return reply(403, { error: 'origin' });
    try {
      return await route(req);
    } catch (e) {
      console.error(`Accounts, ${what}:`, e instanceof Error ? e.message : e);
      return reply(500, { error: 'server' });
    }
  };
}
