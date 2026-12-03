// Privacy: no personal data is persisted or logged. In-memory only (R8.4, R8.5, R11.9).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { buildApp } from '../src/server/app.ts';
import { MockProvider } from '../src/llm/mock.ts';
import { emptyFacts } from '../src/core/validate.ts';

const SENTINEL = 'ZZ-PRIVACY-SENTINEL-13579';
const ROOT = process.cwd();
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'scratch']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function snapshot(): Map<string, number> {
  return new Map(walk(ROOT).map((f) => [f, statSync(f).mtimeMs]));
}

afterEach(() => vi.restoreAllMocks());

describe('no persistence and no logging of personal data', () => {
  it('a sentinel in the text and in the facts never reaches logs, responses logs or disk', async () => {
    const consoleSpies = (['log', 'error', 'warn', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    const facts = { ...emptyFacts(), age: 70, residence_state: SENTINEL };
    const provider = new MockProvider([JSON.stringify(facts), 'bad', 'bad', new Error(`provider failed with ${SENTINEL}`)]);
    const app = await buildApp({ providerResolver: () => ({ ok: true, provider }), state: 'Sample State' });

    const before = snapshot();
    const responses: string[] = [];
    const send = async (url: string, payload: unknown) => {
      const r = await app.inject({ method: 'POST', url, payload: payload as object });
      responses.push(r.body);
      return r;
    };

    await send('/api/extract', { text: `my story ${SENTINEL}` }); // ok
    await send('/api/extract', { text: `my story ${SENTINEL}` }); // invalid twice -> error
    await send('/api/extract', { text: `my story ${SENTINEL}` }); // provider throws with the sentinel in its message
    await send('/api/evaluate', { facts }); // ok
    await send('/api/evaluate', { facts: { ...facts, age: 'x' } }); // invalid
    await send('/api/evaluate', { facts: { ...facts, eligible: true } }); // invalid
    await app.close();

    const after = snapshot();

    // 1. nothing logged
    const logged = [...consoleSpies.flatMap((s) => s.mock.calls), ...stdout.mock.calls, ...stderr.mock.calls].flat().map(String).join('\n');
    expect(logged).not.toContain(SENTINEL);

    // 2. error responses from the provider path do not echo provider messages
    expect(responses[2]).not.toContain(SENTINEL);

    // 3. no file was created or changed anywhere in the repo
    const changed = [...after].filter(([f, t]) => before.get(f) !== t).map(([f]) => relative(ROOT, f));
    expect(changed).toEqual([]);

    // 4. the sentinel is in no file on disk except this test
    for (const f of after.keys()) {
      if (f.endsWith('privacy.test.ts') || f.endsWith('mcp.test.ts')) continue;
      if (/\.(png|jpg|ico|lock)$/.test(f)) continue;
      expect(readFileSync(f, 'utf8').includes(SENTINEL), relative(ROOT, f)).toBe(false);
    }
  });

  it('error logs hold the error class and route only', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = await buildApp({ state: 'Sample State', rulesDir: join(ROOT, 'tests', 'does-not-exist') });
    const r = await app.inject({ method: 'POST', url: '/api/evaluate', payload: { facts: { ...emptyFacts(), residence_state: SENTINEL } } });
    expect(r.statusCode).toBe(500);
    expect(err).toHaveBeenCalled();
    for (const call of err.mock.calls) {
      const line = call.map(String).join(' ');
      expect(line).toMatch(/^\[error\] \/api\/evaluate \w+$/);
      expect(line).not.toContain(SENTINEL);
    }
    await app.close();
  });

  it('the browser code uses no storage, cookies or IndexedDB', () => {
    const files = walk(join(ROOT, 'src', 'web')).filter((f) => /\.(ts|tsx)$/.test(f));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      expect(text, relative(ROOT, f)).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|caches\.open|openDatabase/);
    }
  });

  it('the server, engine and LLM code never write files', () => {
    const dirs = ['server', 'core', 'llm'].map((d) => join(ROOT, 'src', d));
    for (const f of dirs.flatMap((d) => walk(d)).filter((f) => f.endsWith('.ts'))) {
      expect(readFileSync(f, 'utf8'), relative(ROOT, f)).not.toMatch(
        /\b(writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|mkdirSync|mkdir|rename|copyFile|openSync)\b/,
      );
    }
  });

  it('the only file the MCP server writes is a private temp report that holds test names, then deletes it', () => {
    const text = readFileSync(join(ROOT, 'src', 'mcp', 'server.ts'), 'utf8');
    expect(text).toMatch(/mkdtempSync\(join\(tmpdir\(\)/);
    expect(text).toMatch(/rmSync\(dir/);
    expect(text).not.toMatch(/\b(writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream)\b/);
  });

  it('no database or storage packages are installed', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    const names = Object.keys(pkg.dependencies);
    for (const n of names) expect(n).not.toMatch(/sqlite|postgres|^pg$|mysql|mongo|redis|prisma|sequelize|typeorm|knex|level|nedb|lowdb|session|cookie|passport|auth/i);
  });

  it('there are no accounts: no login, signup or user routes', () => {
    const text = readFileSync(join(ROOT, 'src', 'server', 'app.ts'), 'utf8');
    expect(text).not.toMatch(/login|signup|sign-up|\/api\/users?|\/api\/auth|\/api\/account|password/i);
  });

  it('the UI tells the user their text goes to a third-party service, and the disclaimer is present', () => {
    const app = readFileSync(join(ROOT, 'src', 'server', 'app.ts'), 'utf8');
    expect(app).toMatch(/third-party/);
    const ui = readFileSync(join(ROOT, 'src', 'web', 'App.tsx'), 'utf8');
    expect(ui).toContain('Informational tool. Confirm with the issuing office.');
  });
});
