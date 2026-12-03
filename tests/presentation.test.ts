import { describe, it, expect } from 'vitest';
import { BANNED_WORDS, UNVERIFIED_BADGE, UNVERIFIED_NOTE, findBannedWords, present } from '../src/core/presentation.ts';
import { explainDecision } from '../src/core/explain.ts';
import { DISCLAIMER, type Decision, type Outcome } from '../src/core/types.ts';
import type { Facts } from '../src/core/validate.ts';
import { evalFixture, evalReal } from './helpers.ts';

function fake(outcome: Outcome, verification: 'verified' | 'unverified'): Decision {
  return {
    scheme: 's',
    label: 'S',
    outcome,
    missingFacts: [],
    missingDocuments: [],
    verification,
    proof: { kind: 'scheme', goal: 's', status: 'pass', factsUsed: [], children: [] },
    disclaimer: DISCLAIMER,
  };
}

const outcomes: Outcome[] = ['eligible', 'not_eligible', 'needs_info'];

describe('presentation of unverified results', () => {
  it.each(outcomes)('unverified + %s: unverified tone, badge, note, disclaimer', (o) => {
    const p = present(fake(o, 'unverified'));
    expect(p.tone).toBe('unverified');
    expect(p.badge).toBe(UNVERIFIED_BADGE);
    expect(p.note).toBe(UNVERIFIED_NOTE);
    expect(p.disclaimer).toBe('Informational tool. Confirm with the issuing office.');
    expect(p.tone.startsWith('verified')).toBe(false);
  });

  it.each(outcomes)('unverified + %s never uses the banned words outside the notice', (o) => {
    const p = present(fake(o, 'unverified'));
    const text = [p.heading, p.badge, p.note, p.disclaimer].join(' ');
    expect(findBannedWords(text)).toEqual([]);
    // the only permitted use is the negated notice
    expect(text).toContain('Not an official result');
  });

  it.each(outcomes)('verified + %s has a verified tone and no unverified badge', (o) => {
    const p = present(fake(o, 'verified'));
    expect(p.tone.startsWith('verified')).toBe(true);
    expect(p.badge).toBeNull();
    expect(p.note).toBeNull();
    expect(findBannedWords([p.heading, p.disclaimer].join(' '))).toEqual([]);
  });

  it('the banned words are exactly official, confirmed and approved', () => {
    expect([...BANNED_WORDS]).toEqual(['official', 'confirmed', 'approved']);
    expect(findBannedWords('this is official')).toEqual(['official']);
    expect(findBannedWords('Confirmed and approved')).toEqual(['confirmed', 'approved']);
    expect(findBannedWords(`${UNVERIFIED_NOTE}`)).toEqual([]);
  });

  it('all real placeholder results are presented as unverified, in every outcome', async () => {
    const samples: Partial<Facts>[] = [
      {}, // needs_info everywhere
      { age: 70, annual_income: 5, residence_state: 'Sample State', residence_years: 9, marital_status: 'widowed', disability_percentage: 90, documents_held: ['disability_certificate'] }, // eligible
      { age: 5, annual_income: 9e6, residence_state: 'Other', residence_years: 0, marital_status: 'single', disability_percentage: 1, documents_held: [] }, // not_eligible
    ];
    const seen = new Set<Outcome>();
    for (const f of samples) {
      const r = await evalReal(f);
      for (const d of r.decisions) {
        seen.add(d.outcome);
        const p = present(d);
        expect(p.tone).toBe('unverified');
        expect(p.badge).toBe(UNVERIFIED_BADGE);
        const text = explainDecision(d);
        expect(findBannedWords(text), d.scheme).toEqual([]);
        expect(text).toContain('Informational tool. Confirm with the issuing office.');
        expect(text).toContain(UNVERIFIED_BADGE);
      }
    }
    expect([...seen].sort()).toEqual(['eligible', 'needs_info', 'not_eligible']);
  });

  it('a verified decision (complete source) is presented without the unverified badge', async () => {
    const d = (await evalFixture({ age: 20 })).fx_verified;
    expect(d.verification).toBe('verified');
    const p = present(d);
    expect(p.tone).toBe('verified-eligible');
    expect(p.badge).toBeNull();
    const text = explainDecision(d);
    expect(text).not.toContain(UNVERIFIED_BADGE);
    expect(text).toContain('Source: Test Order 1, Section 2, 2000-01-01');
  });
});

describe('explanation text', () => {
  it('is deterministic and names the missing facts in plain words', async () => {
    const d = (await evalFixture({ age: 20 })).fx_and;
    const a = explainDecision(d);
    const b = explainDecision(d);
    expect(a).toBe(b);
    expect(a).toContain('We still need: yearly income');
    expect(a).toContain('We need to know: yearly income');
    expect(a).not.toMatch(/\bnull\b/);
  });
});
