import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import type { Api, openStore } from './server/api';
import { loadKeys } from './server/keys';

/** Runs the leaderboard inside the dev server, so `npm run dev` is all you need. */
function leaderboard(): Plugin {
  return {
    name: 'bikle-leaderboard',
    apply: (_, env) => env.command === 'serve' && !process.env.VITEST,
    configureServer(server) {
      loadKeys();
      process.env.BIKLE_DEV = '1'; // codes are shown in the game as long as there is no email account to send them from
      let api: Promise<Api> | null = null;
      let store: ReturnType<typeof openStore> | null = null;
      // The leaderboard rides every run again, so it must never run older code than the game.
      server.watcher.on('change', (file) => {
        if (/[\\/](server|src[\\/](sim|gen))[\\/]|[\\/]src[\\/][^\\/]+\.ts$/.test(file)) api = null;
      });
      const getApi = (): Promise<Api> => (api ??= server.ssrLoadModule('/server/api.ts').then((m) => new m.Api((store ??= m.openStore(process.env.BIKLE_DB ?? 'data/bikle.db'))) as Api));
      // Only while developing: /give puts Bikles in this browser's wallet, to try the boxes. /give?500 for another amount.
      server.middlewares.use('/give', (req, res) => {
        const n = Number(new URL(req.url ?? '/', 'http://x').search.slice(1)) || 100_000;
        if (req.method === 'POST') {
          console.log(`Gave ${n} Bikles`);
          return void getApi().then((a) => {
            a.give(req, n);
            server.ws.send({ type: 'full-reload' }); // other tabs still have the old wallet in mind
            res.end();
          });
        }
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.end(`<script type="module">
          const key = 'bikle.wallet.v1';
          const w = JSON.parse(localStorage.getItem(key) ?? 'null') ?? { bolts: 100 };
          w.bolts += ${n};
          localStorage.setItem(key, JSON.stringify(w));
          await fetch(location.href, { method: 'POST' });
          location.replace('/');
        </script>`);
      });
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        getApi().then((a) => a.handle(req, res)).catch((e: unknown) => {
          api = null;
          next(e);
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [leaderboard()],
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
  worker: { format: 'es' },
  server: { port: 5178, host: true, watch: { ignored: ['**/data/**'] } },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 20000 },
});
