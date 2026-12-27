import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import type { Api } from './server/api';

/** Runs the leaderboard inside the dev server, so `npm run dev` is all you need. */
function leaderboard(): Plugin {
  return {
    name: 'bikle-leaderboard',
    apply: (_, env) => env.command === 'serve' && !process.env.VITEST,
    configureServer(server) {
      let api: Promise<Api> | null = null;
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        api ??= server.ssrLoadModule('/server/api.ts').then((m) => new m.Api(m.openStore(process.env.BIKLE_DB ?? 'data/bikle.db')) as Api);
        api.then((a) => a.handle(req, res)).catch((e: unknown) => {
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
