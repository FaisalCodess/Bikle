import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

/** Reads the file `.env`, where the Stripe key is kept. It never goes into the game or into git. */
export function loadKeys(): void {
  if (!existsSync('.env')) return;
  for (const [k, v] of Object.entries(parseEnv(readFileSync('.env', 'utf8')))) if (v) process.env[k] = v;
}
