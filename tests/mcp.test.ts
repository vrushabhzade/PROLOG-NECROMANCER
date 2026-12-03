import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer, RULE_TEST_FILES } from '../src/mcp/server.ts';
import { MockProvider } from '../src/llm/mock.ts';
import { emptyFacts } from '../src/core/validate.ts';

const DISCLAIMER = 'Informational tool. Confirm with the issuing office.';
const SENTINEL = 'ZZ-MCP-SENTINEL-24680';
const facts = { ...emptyFacts(), age: 70, annual_income: 40000, residence_state: 'Sample State', residence_years: 9, marital_status: 'widowed' };

let client: Client;
let provider: MockProvider;

async function call(name: string, args: Record<string, unknown> = {}) {
  const res = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { type: string; text: string }[] };
  const text = res.content[0]?.text ?? '';
  let body: Record<string, any> = {};
  try {
    body = JSON.parse(text);
  } catch {
    // SDK-level validation errors are plain text
  }
  return { isError: res.isError === true, body, text };
}

beforeAll(async () => {
  provider = new MockProvider([
    JSON.stringify(facts), // extract_facts valid
    'bad', 'worse', // extract_facts invalid twice
  ]);
  const server = createMcpServer({
    providerResolver: () => ({ ok: true, provider }),
    state: 'Sample State',
    ruleTestFiles: ['tests/lint.test.ts'],
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(b);
});
afterAll(async () => {
  await client.close();
});

describe('MCP server', () => {
  it('exposes exactly the five tools, each with an input schema', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['evaluate_eligibility', 'explain_proof', 'extract_facts', 'list_rules', 'run_rule_tests']);
    for (const t of tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.description?.length).toBeGreaterThan(10);
    }
  });

  describe('extract_facts', () => {
    it('returns a validated fact object and the disclaimer', async () => {
      const r = await call('extract_facts', { text: 'I am 70' });
      expect(r.isError).toBe(false);
      expect(r.body.facts.age).toBe(70);
      expect(r.body.disclaimer).toBe(DISCLAIMER);
      expect(Object.keys(r.body)).not.toContain('decisions');
    });
    it('rejects invalid model output twice and returns a typed error with no facts', async () => {
      const r = await call('extract_facts', { text: 'I am 70' });
      expect(r.isError).toBe(true);
      expect(r.body.error.code).toBe('extraction_failed');
      expect(r.body.facts).toBeUndefined();
      expect(r.body.disclaimer).toBe(DISCLAIMER);
    });
    it('rejects invalid input (missing text)', async () => {
      const r = await call('extract_facts', {});
      expect(r.isError).toBe(true);
    });
    it('reports a config error when no provider is configured', async () => {
      const server = createMcpServer({
        providerResolver: () => ({ ok: false, error: { code: 'config', message: 'no key' } }),
        state: 'Sample State',
      });
      const [a, b] = InMemoryTransport.createLinkedPair();
      await server.connect(a);
      const c = new Client({ name: 't', version: '0' });
      await c.connect(b);
      const res = (await c.callTool({ name: 'extract_facts', arguments: { text: 'x' } })) as { isError?: boolean; content: { text: string }[] };
      expect(res.isError).toBe(true);
      expect(JSON.parse(res.content[0].text).error.code).toBe('config');
      await c.close();
    });
  });

  describe('evaluate_eligibility', () => {
    it('returns per-scheme outcomes, proofs, follow-ups and the disclaimer', async () => {
      const r = await call('evaluate_eligibility', { facts });
      expect(r.isError).toBe(false);
      expect(r.body.disclaimer).toBe(DISCLAIMER);
      const d = Object.fromEntries((r.body.decisions as any[]).map((x) => [x.scheme, x]));
      expect(d.sample_widow.outcome).toBe('eligible');
      expect(d.sample_elderly.outcome).toBe('eligible');
      expect(d.sample_disability.outcome).toBe('needs_info');
      expect(d.sample_disability.missingFacts).toEqual(['disability_percentage', 'documents_held']);
      for (const x of Object.values<any>(d)) {
        expect(x.proof.kind).toBe('scheme');
        expect(x.verification).toBe('unverified');
      }
      expect((r.body.followUps as any[]).map((q) => q.field)).toEqual(['disability_percentage', 'documents_held']);
    });
    it('rejects facts that do not match the schema, with field errors', async () => {
      const r = await call('evaluate_eligibility', { facts: { ...facts, age: 'old' } });
      expect(r.isError).toBe(true);
      expect(r.body.error.code).toBe('invalid_facts');
      expect(r.body.error.fields[0].field).toBe('age');
      expect(r.body.decisions).toBeUndefined();
    });
    it('rejects a fact object with an eligibility claim', async () => {
      const r = await call('evaluate_eligibility', { facts: { ...facts, eligible: true } });
      expect(r.isError).toBe(true);
      expect(r.body.decisions).toBeUndefined();
    });
    it('rejects input that is not an object', async () => {
      const r = await call('evaluate_eligibility', { facts: 'age 70' });
      expect(r.isError).toBe(true);
    });
  });

  describe('explain_proof', () => {
    it('returns plain text built from the proof, without the LLM', async () => {
      const callsBefore = provider.calls.length;
      const r = await call('explain_proof', { facts, scheme: 'sample_widow' });
      expect(r.isError).toBe(false);
      expect(r.body.text).toContain('How this was worked out:');
      expect(r.body.text).toContain('UNVERIFIED RULE');
      expect(r.body.text).toContain(DISCLAIMER);
      expect(r.body.outcome).toBe('eligible');
      expect(provider.calls.length).toBe(callsBefore);
    });
    it('returns a typed error for an unknown scheme', async () => {
      const r = await call('explain_proof', { facts, scheme: 'nope' });
      expect(r.isError).toBe(true);
      expect(r.body.error.code).toBe('unknown_scheme');
      expect(r.body.error.schemes).toContain('sample_widow');
    });
    it('rejects invalid facts', async () => {
      const r = await call('explain_proof', { facts: { age: 1 }, scheme: 'sample_widow' });
      expect(r.isError).toBe(true);
      expect(r.body.error.code).toBe('invalid_facts');
    });
  });

  describe('list_rules', () => {
    it('lists every rule with source and verification status', async () => {
      const r = await call('list_rules');
      expect(r.isError).toBe(false);
      const rules = r.body.rules as any[];
      expect(rules.length).toBe(12);
      expect(new Set(rules.map((x) => x.scheme))).toEqual(new Set(['sample_disability', 'sample_elderly', 'sample_widow']));
      for (const x of rules) {
        expect(x.ruleId).toMatch(/^r_/);
        expect(x.source).toEqual({ document: '', section: '', date: '' });
        expect(x.verification).toBe('unverified');
        expect(x.text.length).toBeGreaterThan(5);
      }
      expect(r.body.disclaimer).toBe(DISCLAIMER);
    });
  });

  describe('run_rule_tests', () => {
    it('runs the suite and returns counts and failing test names only', async () => {
      const r = await call('run_rule_tests');
      expect(r.isError).toBe(false);
      expect(r.body.failed).toBe(0);
      expect(r.body.passed).toBeGreaterThan(20);
      expect(r.body.failures).toEqual([]);
      expect(r.body.allPassed).toBe(true);
      expect(r.body.disclaimer).toBe(DISCLAIMER);
    }, 120_000);
  });

  it('adds the disclaimer to every result, including errors', async () => {
    for (const [name, args] of [
      ['evaluate_eligibility', { facts }],
      ['evaluate_eligibility', { facts: { ...facts, age: -1 } }],
      ['list_rules', {}],
    ] as const) {
      const r = await call(name, args as Record<string, unknown>);
      expect(r.body.disclaimer, name).toBe(DISCLAIMER);
    }
  });

  it('does not log user input or fact values', async () => {
    const spies = (['log', 'error', 'warn', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      provider = new MockProvider([]);
      await call('evaluate_eligibility', { facts: { ...facts, residence_state: SENTINEL } });
      await call('explain_proof', { facts: { ...facts, residence_state: SENTINEL }, scheme: 'sample_widow' });
      await call('evaluate_eligibility', { facts: { ...facts, residence_state: SENTINEL, age: 'bad' } });
      const logged = [...spies.flatMap((s) => s.mock.calls), ...stderr.mock.calls, ...stdout.mock.calls].flat().map(String).join('\n');
      expect(logged).not.toContain(SENTINEL);
    } finally {
      [...spies, stderr, stdout].forEach((s) => s.mockRestore());
    }
  });
});

describe('MCP registration', () => {
  const root = process.cwd();
  const check = (text: string) => {
    const cfg = JSON.parse(text);
    const s = cfg.mcpServers['prolog-necromancer'];
    expect(s.command).toBeTruthy();
    expect(s.args.join(' ')).toContain('src/mcp/main.ts');
    expect(s.disabled).toBe(false);
    // The key must never be in the config file.
    expect(JSON.stringify(cfg)).not.toMatch(/api[_-]?key["']?\s*:\s*["'][^"'$]{8,}/i);
    expect(Object.keys(s.env ?? {})).not.toContain('LLM_API_KEY_VALUE');
  };

  it('mcp.json.example is a valid registration with no key in it', () => {
    check(readFileSync(join(root, 'mcp.json.example'), 'utf8'));
  });

  const registered = existsSync(join(root, '.kiro', 'settings', 'mcp.json'));
  it.skipIf(!registered)('.kiro/settings/mcp.json registers the server with no key in it', () => {
    check(readFileSync(join(root, '.kiro', 'settings', 'mcp.json'), 'utf8'));
  });

  it('RULE_TEST_FILES matches the test:rules script in package.json', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    const files = pkg.scripts['test:rules'].split(/\s+/).filter((x) => x.startsWith('tests/'));
    expect(files).toEqual(RULE_TEST_FILES);
  });
});
