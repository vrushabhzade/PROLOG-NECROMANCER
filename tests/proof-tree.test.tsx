// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProofTree } from '../src/web/components/ProofTree.tsx';
import { ResultCard } from '../src/web/components/ResultCard.tsx';
import { findBannedWords, UNVERIFIED_BADGE, UNVERIFIED_NOTE } from '../src/core/presentation.ts';
import type { Decision } from '../src/core/types.ts';
import { evalFixture, evalReal } from './helpers.ts';

afterEach(cleanup);

let needsInfo: Decision; // fx_and with age only: one rule met, one unknown
let verified: Decision; // fx_verified, complete source
let realElderly: Decision;

beforeAll(async () => {
  const d = await evalFixture({ age: 20 });
  needsInfo = d.fx_and;
  verified = d.fx_verified;
  const r = await evalReal({ age: 70, annual_income: 5, residence_state: 'Sample State' });
  realElderly = r.decisions.find((x) => x.scheme === 'sample_elderly')!;
});

describe('ProofTree', () => {
  it('shows only the root expanded, with every other node collapsed', () => {
    render(<ProofTree root={needsInfo.proof} />);
    const items = screen.getAllByRole('treeitem');
    expect(items).toHaveLength(1 + needsInfo.proof.children.length);
    expect(items[0].getAttribute('aria-expanded')).toBe('true');
    for (const rule of items.slice(1)) expect(rule.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows the UNVERIFIED RULE badge on every rule whose source is empty, without opening anything', () => {
    render(<ProofTree root={needsInfo.proof} />);
    expect(screen.getAllByText(UNVERIFIED_BADGE)).toHaveLength(needsInfo.proof.children.length);
  });

  it('puts the source under each rule\'s Details toggle', async () => {
    const user = userEvent.setup();
    render(<ProofTree root={needsInfo.proof} />);
    expect(screen.queryByText('Source: Source not provided')).toBeNull(); // plain sentence first
    const toggles = screen.getAllByRole('button', { name: 'Details' });
    expect(toggles).toHaveLength(needsInfo.proof.children.length);
    expect(toggles[0].getAttribute('aria-expanded')).toBe('false');
    await user.click(toggles[0]);
    expect(screen.getByRole('button', { name: 'Hide details' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByText('Source: Source not provided')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getAllByText('Source: Source not provided')).toHaveLength(needsInfo.proof.children.length);
  });

  it('shows the citation and no badge when the source is complete', async () => {
    const user = userEvent.setup();
    render(<ProofTree root={verified.proof} />);
    await user.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByText('Source: Test Order 1, Section 2, 2000-01-01')).toBeTruthy();
    expect(screen.queryByText(UNVERIFIED_BADGE)).toBeNull();
  });

  it('shows the facts used for a rule, with rule values marked, under Details', async () => {
    const user = userEvent.setup();
    render(<ProofTree root={realElderly.proof} />);
    await user.click(screen.getByRole('button', { name: 'Expand all' }));
    const text = document.body.textContent ?? '';
    expect(text).toContain('Facts used');
    expect(text).toContain('age = 70');
    expect(text).toContain('min age = 60 (rule)');
    expect(text).toContain('r_elderly_min_age'); // the rule identifier is shown too
  });

  it('marks each step with an icon and the status in words, never colour alone', () => {
    render(<ProofTree root={needsInfo.proof} />);
    for (const item of screen.getAllByRole('treeitem')) {
      const row = item.querySelector('.node-row')!;
      expect(row.querySelector('.tl-icon svg')).toBeTruthy();
      expect(row.querySelector('.status')!.textContent).toMatch(/^(Met|Not met|Unknown)$/);
    }
  });

  it('Expand all reveals the missing-fact node, Collapse all hides it again', async () => {
    const user = userEvent.setup();
    render(<ProofTree root={needsInfo.proof} />);
    expect(screen.queryByText(/We need to know: yearly income/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByText(/We need to know: yearly income/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.queryByText(/We need to know: yearly income/)).toBeNull();
    // back to the initial view: the root is open and its rules are collapsed
    expect(screen.getAllByRole('treeitem')).toHaveLength(1 + needsInfo.proof.children.length);
  });

  it('is operable by keyboard: arrows move, expand and collapse; Enter toggles', async () => {
    const user = userEvent.setup();
    render(<ProofTree root={needsInfo.proof} />);
    const root = screen.getAllByRole('treeitem')[0];
    root.focus();
    expect(document.activeElement).toBe(root);

    await user.keyboard('{ArrowDown}');
    const firstRule = document.activeElement as HTMLElement;
    expect(firstRule.getAttribute('role')).toBe('treeitem');
    expect(firstRule.getAttribute('aria-level')).toBe('2');
    expect(firstRule.getAttribute('aria-expanded')).toBe('false');

    await user.keyboard('{ArrowRight}'); // expand
    expect(firstRule.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard('{ArrowRight}'); // move to first child
    const child = document.activeElement as HTMLElement;
    expect(child).not.toBe(firstRule);
    expect(child.getAttribute('aria-level')).toBe('3');

    await user.keyboard('{ArrowLeft}'); // from a collapsed or leaf child, go to parent
    expect(document.activeElement).toBe(firstRule);
    await user.keyboard('{ArrowLeft}'); // collapse
    expect(firstRule.getAttribute('aria-expanded')).toBe('false');

    await user.keyboard('{Enter}'); // toggle open
    expect(firstRule.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard(' '); // toggle closed
    expect(firstRule.getAttribute('aria-expanded')).toBe('false');

    await user.keyboard('{End}');
    const items = screen.getAllByRole('treeitem');
    expect(document.activeElement).toBe(items[items.length - 1]);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(items[0]);
  });

  it('only one tree item is in the tab order (roving tabindex)', () => {
    render(<ProofTree root={needsInfo.proof} />);
    const tabbable = screen.getAllByRole('treeitem').filter((i) => i.getAttribute('tabindex') === '0');
    expect(tabbable).toHaveLength(1);
  });

  it('every item has an accessible name and the tree is labelled', () => {
    render(<ProofTree root={needsInfo.proof} />);
    expect(screen.getByRole('tree', { name: /worked out/i })).toBeTruthy();
    for (const i of screen.getAllByRole('treeitem')) expect(i.getAttribute('aria-labelledby')).toBeTruthy();
  });
});

describe('ResultCard', () => {
  it('unverified result: dashed unverified tone, badge, note, disclaimer, no verified styling', () => {
    render(<ResultCard decision={realElderly} />);
    const card = screen.getByRole('article');
    expect(card.getAttribute('data-tone')).toBe('unverified');
    expect(card.className).toContain('tone-unverified');
    expect(card.className).not.toMatch(/tone-verified/);
    // The badge appears once on the card, with an explanation as its tooltip.
    const badges = within(card).getAllByText(UNVERIFIED_BADGE);
    expect(badges).toHaveLength(1);
    const tip = document.getElementById(badges[0].getAttribute('aria-describedby')!)!;
    expect(tip.getAttribute('role')).toBe('tooltip');
    expect(tip.textContent).toMatch(/sample values/);
    expect(badges[0].getAttribute('tabindex')).toBe('0'); // reachable by keyboard
    expect(within(card).getByText(UNVERIFIED_NOTE)).toBeTruthy();
    // Outcome shown by icon + words, and the card carries the outcome for colour.
    expect(card.className).toContain('outcome-needs_info');
    expect(card.querySelector('.result-icon svg')).toBeTruthy();
    expect(within(card).getByText('Informational tool. Confirm with the issuing office.')).toBeTruthy();
    expect(findBannedWords(card.textContent ?? '')).toEqual([]);
  });

  it('shows what is missing for needs_info and opens the proof on request', async () => {
    const user = userEvent.setup();
    render(<ResultCard decision={realElderly} />);
    expect(realElderly.outcome).toBe('needs_info');
    const needed = screen.getByRole('list', { name: 'Still needed:' });
    expect(within(needed).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['years you have lived in that state']);
    expect(screen.queryByRole('tree')).toBeNull();
    const toggle = screen.getByRole('button', { name: /Show how this was worked out/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await user.click(toggle);
    expect(screen.getByRole('tree')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Hide how this was worked out/ }).getAttribute('aria-expanded')).toBe('true');
  });

  it('verified result: verified tone and no unverified badge', () => {
    render(<ResultCard decision={verified} />);
    const card = screen.getByRole('article');
    expect(card.getAttribute('data-tone')).toBe('verified-eligible');
    expect(within(card).queryByText(UNVERIFIED_BADGE)).toBeNull();
    expect(within(card).queryByText(UNVERIFIED_NOTE)).toBeNull();
  });
});
