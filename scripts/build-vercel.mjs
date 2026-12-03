// Builds a Vercel deployment with the Build Output API (https://vercel.com/docs/build-output-api).
//   .vercel/output/static/        the built web UI (from `vite build`, dist/web)
//   .vercel/output/functions/api.func/   the API as one Node function, with the rule and engine files it reads
// Run by Vercel through vercel.json, or locally: npm run build:vercel
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const OUT = '.vercel/output';
const FN = join(OUT, 'functions', 'api.func');

rmSync(OUT, { recursive: true, force: true });

// 1. Web UI
execSync('npx vite build', { stdio: 'inherit' });
cpSync('dist/web', join(OUT, 'static'), { recursive: true });

// 2. API function. The bundle sits two folders deep (bundle/server/) so the engine's ROOT
//    (two levels up from its own file) resolves to the function root, where rules/, engine/ and config/ are copied.
mkdirSync(join(FN, 'bundle', 'server'), { recursive: true });
await build({
  entryPoints: ['deploy/vercel-handler.ts'],
  outfile: join(FN, 'bundle', 'server', 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  external: ['tau-prolog'], // loaded with createRequire at run time; copied below
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
});
for (const dir of ['rules', 'engine', 'config', 'schema']) cpSync(dir, join(FN, dir), { recursive: true });
cpSync('node_modules/tau-prolog', join(FN, 'node_modules', 'tau-prolog'), { recursive: true });
if (!existsSync(join(FN, 'node_modules', 'tau-prolog', 'modules', 'lists.js'))) throw new Error('tau-prolog lists module missing');

writeFileSync(join(FN, 'package.json'), JSON.stringify({ type: 'module' }) + '\n');
writeFileSync(
  join(FN, '.vc-config.json'),
  JSON.stringify(
    { runtime: 'nodejs22.x', handler: 'bundle/server/index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60 },
    null,
    2,
  ) + '\n',
);

// 3. Routing: /api/* goes to the function, everything else is the static UI.
writeFileSync(
  join(OUT, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '^/api/(.*)$', dest: '/api?__p=$1' },
        { handle: 'filesystem' },
        { src: '^/(.*)$', dest: '/index.html' },
      ],
    },
    null,
    2,
  ) + '\n',
);
console.log('Vercel build output written to .vercel/output');
