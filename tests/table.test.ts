import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Facts } from '../src/core/validate.ts';
import type { Outcome } from '../src/core/types.ts';
import { evalReal } from './helpers.ts';

interface Case {
  name: string;
  facts: Partial<Facts>;
  expect: { outcome: Outcome; missing?: string[]; missingDocuments?: string[] };
}
interface CaseFile {
  scheme: string;
  cases: Case[];
}

const dir = join(process.cwd(), 'tests', 'cases');
const files: CaseFile[] = readdirSync(dir)
  .filter((n) => n.endsWith('.json'))
  .sort()
  .map((n) => JSON.parse(readFileSync(join(dir, n), 'utf8')) as CaseFile);

describe('table-driven cases: coverage', () => {
  it('covers the three shipped schemes', () => {
    expect(files.map((f) => f.scheme).sort()).toEqual(['sample_disability', 'sample_elderly', 'sample_widow']);
  });
  it.each(files.map((f) => [f.scheme, f] as const))('%s has at least 5 eligible, 5 not_eligible, 5 needs_info', (_s, f) => {
    const count = (o: Outcome) => f.cases.filter((c) => c.expect.outcome === o).length;
    expect(count('eligible')).toBeGreaterThanOrEqual(5);
    expect(count('not_eligible')).toBeGreaterThanOrEqual(5);
    expect(count('needs_info')).toBeGreaterThanOrEqual(5);
  });
  it('every needs_info case declares its expected missing facts', () => {
    for (const f of files) {
      for (const c of f.cases) {
        if (c.expect.outcome === 'needs_info') expect(c.expect.missing, `${f.scheme}: ${c.name}`).toBeDefined();
      }
    }
  });
});

for (const f of files) {
  describe(`table-driven cases: ${f.scheme}`, () => {
    it.each(f.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
      const run1 = await evalReal(c.facts);
      const d = run1.decisions.find((x) => x.scheme === f.scheme)!;
      expect(d, 'scheme missing from result').toBeDefined();
      expect(d.outcome).toBe(c.expect.outcome);
      expect(d.missingFacts).toEqual(c.expect.outcome === 'needs_info' ? c.expect.missing : []);
      if (c.expect.missingDocuments) expect(d.missingDocuments).toEqual(c.expect.missingDocuments);
      if (c.expect.outcome !== 'needs_info') expect(d.missingDocuments).toEqual([]);
      expect(d.proof.kind).toBe('scheme');
      // Placeholder rules have empty sources, so results must be flagged unverified.
      expect(d.verification).toBe('unverified');
      // Determinism: the same input gives identical JSON.
      const run2 = await evalReal(c.facts);
      expect(JSON.stringify(run2)).toBe(JSON.stringify(run1));
    });
  });
}
