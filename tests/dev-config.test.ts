// Dev server config. A proxy key of '/api' (no slash) also captured the module '/api.ts',
// so the browser got a 404 for the app's own code and showed a blank page.
import { describe, it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import config from '../vite.config.ts';

const server = (config as { server: { host: string; proxy: Record<string, string> } }).server;

describe('vite dev server config', () => {
  it('no proxy prefix captures a source file of the web app', () => {
    const webFiles = readdirSync(join(process.cwd(), 'src', 'web'), { recursive: true })
      .map((f) => '/' + String(f).replace(/\\/g, '/'))
      .filter((f) => /\.(ts|tsx|css|html)$/.test(f));
    expect(webFiles).toContain('/api.ts');
    for (const prefix of Object.keys(server.proxy)) {
      for (const f of webFiles) expect(f.startsWith(prefix), `proxy "${prefix}" would capture ${f}`).toBe(false);
    }
  });

  it('every API route the UI calls is covered by the proxy', () => {
    for (const route of ['/api/config', '/api/extract', '/api/extract-document', '/api/evaluate']) {
      expect(Object.keys(server.proxy).some((p) => route.startsWith(p)), route).toBe(true);
    }
  });

  it('binds to loopback only', () => {
    expect(server.host).toBe('127.0.0.1');
  });
});
