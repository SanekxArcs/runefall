import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { accounts, normalEmail, validDoc } from './accounts';

let pg: PGlite;
let mails: { to: string; subject: string; text: string }[];
let handle: ReturnType<typeof accounts>;
let ip = 0;
const SITE = 'https://game.test';

beforeAll(() => {
  pg = new PGlite();
});
beforeEach(async () => {
  await pg.exec('drop table if exists rf_save, rf_session, rf_code, rf_hit, rf_user cascade');
  mails = [];
  ip++;
  handle = accounts({
    db: { query: async <T>(sql: string, p: unknown[] = []) => (await pg.query<T>(sql, p)).rows },
    secret: 's'.repeat(40),
    mailsADay: 8,
    send: async (to, subject, text) => void mails.push({ to, subject, text }),
  });
});

const call = async (method: string, what: string, body?: unknown, o: { cookie?: string; origin?: string | null; ip?: string } = {}) => {
  const headers: Record<string, string> = { host: 'game.test', 'x-real-ip': o.ip ?? `10.0.0.${ip}` };
  if (o.origin !== null) headers.origin = o.origin ?? SITE;
  if (o.cookie) headers.cookie = `other=1; ${o.cookie}`;
  const res = await handle(new Request(`${SITE}/api/account?do=${what}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  return { status: res.status, body: (await res.json()) as Record<string, any>, cookie: res.headers.get('set-cookie') };
};
const codeIn = (i = mails.length - 1) => /\d{6}/.exec(mails[i].subject)![0];
const signIn = async (email: string) => {
  expect((await call('POST', 'login', { email })).status).toBe(200);
  const r = await call('POST', 'verify', { email, code: codeIn() });
  expect(r.status).toBe(200);
  return { cookie: r.cookie!.split(';')[0], user: r.body.user as string, hasSave: r.body.hasSave as boolean, raw: r.cookie! };
};
const doc = (v: string) => ({ v: 1, data: { 'rf-stats': v }, puts: { abcdefgh12: 'x' } });
const later = (sql: string) => pg.exec(sql);

describe('signing in', () => {
  it('sends a code in the player’s language and opens a session with a cookie scripts cannot read', async () => {
    await call('POST', 'login', { email: ' Player@Mail.PL ', lang: 'pl' });
    expect(mails[0].to).toBe('player@mail.pl');
    expect(mails[0].subject).toContain('Twój kod');
    const r = await call('POST', 'verify', { email: 'player@mail.pl', code: ` ${codeIn().slice(0, 3)} ${codeIn().slice(3)}` });
    expect(r.status).toBe(200);
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(r.cookie).toContain(flag);
    const { rows } = await pg.query<{ hash: string }>('select hash from rf_session');
    expect(r.cookie).not.toContain(rows[0].hash);
  });

  it('takes a code once, for its own address and for ten minutes', async () => {
    await call('POST', 'login', { email: 'a@b.pl' });
    const code = codeIn();
    expect((await call('POST', 'verify', { email: 'c@b.pl', code })).status).toBe(400);
    const both = await Promise.all([1, 2].map(() => call('POST', 'verify', { email: 'a@b.pl', code })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
    await call('POST', 'login', { email: 'd@b.pl' });
    await later(`update rf_code set expires_at = now() - interval '1 second'`);
    expect((await call('POST', 'verify', { email: 'd@b.pl', code: codeIn() })).status).toBe(400);
  });

  it('five wrong guesses spend the code', async () => {
    await call('POST', 'login', { email: 'a@b.pl' });
    const wrong = codeIn() === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await call('POST', 'verify', { email: 'a@b.pl', code: wrong })).status).toBe(400);
    expect((await call('POST', 'verify', { email: 'a@b.pl', code: codeIn() })).status).toBe(400);
  });

  it('limits mails per address, per network and per day', async () => {
    expect((await call('POST', 'login', { email: 'a@b.pl' })).status).toBe(200);
    expect((await call('POST', 'login', { email: 'a@b.pl' })).status).toBe(429);
    for (let i = 0; i < 7; i++) expect((await call('POST', 'login', { email: `p${i}@b.pl` })).status).toBe(200);
    expect((await call('POST', 'login', { email: 'q@b.pl' }, { ip: '9.9.9.9' })).status).toBe(503);
    await later(`delete from rf_hit where key = 'mails'`);
    expect((await call('POST', 'login', { email: 'z1@b.pl' })).status).toBe(200);
    expect((await call('POST', 'login', { email: 'z2@b.pl' })).status).toBe(429);
    expect((await call('POST', 'login', { email: 'z2@b.pl' }, { ip: '8.8.8.8' })).status).toBe(200);
  });

  it('refuses other sites and bad addresses', async () => {
    expect((await call('POST', 'login', { email: 'a@b.pl' }, { origin: 'https://evil.test' })).status).toBe(403);
    expect((await call('POST', 'login', { email: 'a@b.pl' }, { origin: null })).status).toBe(403);
    for (const bad of ['', 'a', 'a@b', 'a@b.pl, c@d.pl', 'a b@c.pl', 'a@b.pl\nBcc: x@y.pl', null, 5]) expect(normalEmail(bad)).toBeNull();
    expect(mails).toHaveLength(0);
  });
});

describe('the save', () => {
  it('is kept per account; an old revision is refused', async () => {
    const a = await signIn('a@b.pl');
    const b = await signIn('b@b.pl');
    expect(a.hasSave).toBe(false);
    expect((await call('GET', 'save', undefined, a)).body).toEqual({ user: a.user, email: 'a@b.pl', rev: 0, doc: null });
    expect((await call('PUT', 'save', { user: a.user, rev: 0, doc: doc('one') }, a)).body).toEqual({ rev: 1 });
    expect((await call('PUT', 'save', { user: a.user, rev: 0, doc: doc('two') }, a)).status).toBe(409);
    expect((await call('PUT', 'save', { user: a.user, rev: 1, doc: doc('two') }, a)).body).toEqual({ rev: 2 });
    expect((await call('GET', 'save', undefined, a)).body.doc).toEqual(doc('two'));
    expect((await call('GET', 'save', undefined, b)).body.doc).toBeNull();
    // naming another account does not reach it
    expect((await call('PUT', 'save', { user: a.user, rev: 2, doc: doc('hack') }, b)).status).toBe(401);
    const race = await Promise.all(['x', 'y'].map((v) => call('PUT', 'save', { user: a.user, rev: 2, doc: doc(v) }, a)));
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('needs a session: none, a made-up one, one that ended', async () => {
    const a = await signIn('a@b.pl');
    expect((await call('GET', 'save')).status).toBe(401);
    expect((await call('GET', 'save', undefined, { cookie: `__Host-rf-session=${'A'.repeat(43)}` })).status).toBe(401);
    const out = await call('POST', 'logout', {}, a);
    expect(out.cookie).toContain('Max-Age=0');
    expect((await call('GET', 'save', undefined, a)).status).toBe(401);
  });

  it('takes only the game’s own document', async () => {
    expect(validDoc(doc('x'))).toBe(true);
    for (const bad of [null, [], {}, { v: 1, data: { evil: 'x' }, puts: {} }, { v: 1, data: { 'rf-a': 1 }, puts: {} }, { v: 1, data: {}, puts: null }]) expect(validDoc(bad)).toBe(false);
    const a = await signIn('a@b.pl');
    expect((await call('PUT', 'save', { user: a.user, rev: 0, doc: doc('x'.repeat(100_001)) }, a)).status).toBe(413);
  });

  it('deleting the account removes everything and signs out every device', async () => {
    const a = await signIn('a@b.pl');
    await call('PUT', 'save', { user: a.user, rev: 0, doc: doc('one') }, a);
    await later(`delete from rf_hit`);
    const phone = await signIn('a@b.pl');
    expect(phone.hasSave).toBe(true);
    expect((await call('DELETE', 'account', undefined, a)).status).toBe(200);
    expect((await call('GET', 'save', undefined, phone)).status).toBe(401);
    for (const t of ['rf_user', 'rf_session', 'rf_save', 'rf_code']) expect((await pg.query(`select 1 from ${t}`)).rows).toHaveLength(0);
  });
});
