import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../core/engine.ts';
import { registerAllAdapters } from '../llm/adapters/index.ts';
import { buildApp } from './app.ts';

// Optional local .env in the repo root (git-ignored). The key is read from the environment only.
const envFile = join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

registerAllAdapters();
const app = await buildApp();
const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: '127.0.0.1' });
console.log(`Prolog Necromancer API on http://127.0.0.1:${port}`);
