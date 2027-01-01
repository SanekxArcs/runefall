import { neon } from '@neondatabase/serverless';
import { accounts } from '../server/accounts.js';

// Settings of the Vercel project: DATABASE_URL (Neon), AUTH_SECRET, RESEND_API_KEY, MAIL_FROM.
const { DATABASE_URL, AUTH_SECRET, RESEND_API_KEY, MAIL_FROM } = process.env;

const off = async () => Response.json({ error: 'off' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });

function start() {
  if (!DATABASE_URL || !AUTH_SECRET || AUTH_SECRET.length < 32 || !RESEND_API_KEY || !MAIL_FROM) return off;
  const sql = neon(DATABASE_URL);
  return accounts({
    db: { query: async <T>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as T[] },
    secret: AUTH_SECRET,
    mailsADay: 50, // Resend gives 100 a day to all projects of the account together
    async send(to, subject, text) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: MAIL_FROM, to: [to], subject, text }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`Resend answered ${res.status}`);
    },
  });
}
const handle = start();

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
