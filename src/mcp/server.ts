// MCP server factory. Reuses the same core and llm modules as the web app. No logic is duplicated here.
// Nothing is persisted and no user text or fact values are logged. stdout is reserved for the protocol.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { evaluate, listRules, ROOT } from '../core/engine.ts';
import { EngineLimitError, InvalidFactsError } from '../core/errors.ts';
import { explainDecision } from '../core/explain.ts';
import { followUps } from '../core/followups.ts';
import { DISCLAIMER } from '../core/types.ts';
import { validateFacts } from '../core/validate.ts';
import { extractFacts, resolveProvider, type ExtractionError } from '../llm/extractor.ts';
import type { LlmProvider } from '../llm/provider.ts';

export interface McpOptions {
  /** Test hook: supply a provider instead of reading environment variables. */
  providerResolver?: () => { ok: true; provider: LlmProvider } | { ok: false; error: ExtractionError };
  /** Test hook: override the covered state and rules directory. */
  state?: string;
  rulesDir?: string;
  /** Test hook: override which test files run_rule_tests runs. */
  ruleTestFiles?: string[];
}

/** Files run by `npm run test:rules` and by the run_rule_tests tool. Kept in sync with package.json by a test. */
export const RULE_TEST_FILES = [
  'tests/lint.test.ts',
  'tests/engine-core.test.ts',
  'tests/engine-semantics.test.ts',
  'tests/table.test.ts',
  'tests/sources.test.ts',
];

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

function ok(payload: Record<string, unknown>): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify({ ...payload, disclaimer: DISCLAIMER }) }] };
}

function fail(code: string, message: string, extra: Record<string, unknown> = {}): ToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: { code, message, ...extra }, disclaimer: DISCLAIMER }) }],
  };
}

/** Error class only. Never the message, which could carry request data. */
function logError(tool: string, e: unknown): void {
  console.error(`[mcp error] ${tool} ${e instanceof Error ? e.name : 'Error'}`);
}

const factsInput = z.record(z.string(), z.unknown()).describe('A fact object. All eight fields are required keys. Use null for unknown.');

function runVitest(files: string[]): Promise<{ passed: number; failed: number; total: number; failures: string[] }> {
  return new Promise((resolve, reject) => {
    // Vitest 5's JSON reporter writes to a file. Use a private temp directory and delete it afterwards.
    const dir = mkdtempSync(join(tmpdir(), 'pn-rule-tests-'));
    const outFile = join(dir, 'report.json');
    const cleanup = () => rmSync(dir, { recursive: true, force: true });
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITEST')));
    const bin = join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');
    const child = spawn(process.execPath, [bin, 'run', ...files, '--reporter=json', `--outputFile=${outFile}`], {
      cwd: ROOT,
      env,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'ignore'], // discard output: it can contain test data
    });
    const timer = setTimeout(() => child.kill(), 180_000);
    child.on('error', (e) => {
      clearTimeout(timer);
      cleanup();
      reject(e);
    });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const report = JSON.parse(readFileSync(outFile, 'utf8')) as {
          numTotalTests: number;
          numPassedTests: number;
          numFailedTests: number;
          testResults: { assertionResults: { fullName: string; status: string }[] }[];
        };
        const failures = report.testResults.flatMap((f) => f.assertionResults.filter((a) => a.status === 'failed').map((a) => a.fullName));
        resolve({ passed: report.numPassedTests, failed: report.numFailedTests, total: report.numTotalTests, failures });
      } catch {
        reject(new Error('The test runner report could not be read'));
      } finally {
        cleanup();
      }
    });
  });
}

export function createMcpServer(options: McpOptions = {}): McpServer {
  const server = new McpServer({ name: 'prolog-necromancer', version: '0.1.0' });
  const resolver = options.providerResolver ?? (() => resolveProvider());
  const engineOptions = { state: options.state, rulesDir: options.rulesDir };

  server.registerTool(
    'extract_facts',
    {
      title: 'Extract facts',
      description:
        'Read messy text and return a fact object (never a decision). Unknown values are null. Invalid model output is rejected and retried once, then returned as an error.',
      inputSchema: { text: z.string().describe('Free text about one person') },
    },
    async ({ text }) => {
      const resolved = resolver();
      if (!resolved.ok) return fail(resolved.error.code, resolved.error.message);
      const r = await extractFacts(text, resolved.provider);
      if (!r.ok) return fail(r.error.code, r.error.message, r.error.fields ? { fields: r.error.fields } : {});
      return ok({ facts: r.facts });
    },
  );

  server.registerTool(
    'evaluate_eligibility',
    {
      title: 'Evaluate eligibility',
      description:
        'Run the Prolog rules on a fact object. Returns one result per scheme: eligible, not_eligible or needs_info, with missing facts, a full proof tree, a verification flag and follow-up questions.',
      inputSchema: { facts: factsInput },
    },
    async ({ facts }) => {
      const v = validateFacts(facts);
      if (!v.ok) return fail('invalid_facts', 'The facts do not match the fact schema.', { fields: v.errors });
      try {
        const r = await evaluate(v.facts, engineOptions);
        return ok({ decisions: r.decisions, ruleErrors: r.ruleErrors, followUps: followUps(r.decisions), checklist: r.checklist });
      } catch (e) {
        logError('evaluate_eligibility', e);
        return fail(e instanceof EngineLimitError ? 'engine_limit' : 'engine_error', 'The rule engine could not finish.');
      }
    },
  );

  server.registerTool(
    'explain_proof',
    {
      title: 'Explain proof',
      description: 'Plain-language explanation of the proof for one scheme. Built from the proof tree by a fixed formatter. No LLM is used.',
      inputSchema: { facts: factsInput, scheme: z.string().describe('Scheme id, for example sample_elderly') },
    },
    async ({ facts, scheme }) => {
      const v = validateFacts(facts);
      if (!v.ok) return fail('invalid_facts', 'The facts do not match the fact schema.', { fields: v.errors });
      try {
        const r = await evaluate(v.facts, engineOptions);
        const d = r.decisions.find((x) => x.scheme === scheme);
        if (!d) return fail('unknown_scheme', 'No scheme with that id.', { schemes: r.decisions.map((x) => x.scheme) });
        return ok({ scheme: d.scheme, outcome: d.outcome, verification: d.verification, text: explainDecision(d) });
      } catch (e) {
        logError('explain_proof', e);
        if (e instanceof InvalidFactsError) return fail('invalid_facts', 'The facts do not match the fact schema.');
        return fail('engine_error', 'The rule engine could not finish.');
      }
    },
  );

  server.registerTool(
    'list_rules',
    {
      title: 'List rules',
      description: 'List every rule with its scheme, source citation and verification status. A rule with an empty or incomplete source is unverified.',
      inputSchema: {},
    },
    async () => {
      try {
        const r = await listRules(engineOptions);
        return ok({ rules: r.rules, ruleErrors: r.ruleErrors });
      } catch (e) {
        logError('list_rules', e);
        return fail('engine_error', 'The rules could not be loaded.');
      }
    },
  );

  server.registerTool(
    'run_rule_tests',
    {
      title: 'Run rule tests',
      description: 'Run the rule test suite (lint, semantics, table-driven cases, source flags). Returns counts and the names of failing tests only.',
      inputSchema: {},
    },
    async () => {
      try {
        const r = await runVitest(options.ruleTestFiles ?? RULE_TEST_FILES);
        return ok({ ...r, allPassed: r.failed === 0 && r.total > 0 });
      } catch (e) {
        logError('run_rule_tests', e);
        return fail('test_runner_error', 'The test runner could not run.');
      }
    },
  );

  return server;
}
