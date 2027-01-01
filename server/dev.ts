// The account server inside `npm run dev` (with VITE_ACCOUNTS=1): a Postgres in memory, and the
// codes go to the terminal and /tmp-mail instead of an inbox.
import type { Plugin } from 'vite';
import { accounts } from './accounts';

export const devAccounts = (): Plugin => ({
  name: 'dev-accounts',
  apply: 'serve',
  async configureServer(server) {
    const { PGlite } = await import('@electric-sql/pglite');
    const pg = new PGlite();
    let mail = '';
    const handle = accounts({
      db: { query: async <T>(sql: string, params: unknown[] = []) => (await pg.query<T>(sql, params)).rows },
      secret: 'only for development, never for real codes',
      mailsADay: 1000,
      send: async (to, subject, text) => {
        mail = `To: ${to}\n${subject}\n\n${text}`;
        server.config.logger.info(`\n${mail}\n`);
      },
    });
    server.middlewares.use('/tmp-mail', (_req, res) => res.end(mail));
    server.middlewares.use('/api/account', async (req, res) => {
      const parts: Buffer[] = [];
      for await (const c of req) parts.push(c as Buffer);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
      const body = req.method === 'GET' || !parts.length ? undefined : Buffer.concat(parts);
      const answer = await handle(new Request(`http://${req.headers.host}${req.originalUrl}`, { method: req.method, headers, body }));
      res.statusCode = answer.status;
      answer.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(await answer.text());
    });
  },
});
