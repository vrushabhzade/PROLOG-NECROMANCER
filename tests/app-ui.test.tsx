// @vitest-environment jsdom
// The full React app, with fetch routed into the real server and a mock LLM.
import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { render, screen, cleanup, within, waitFor, configure } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FastifyInstance } from 'fastify';
import { App } from '../src/web/App.tsx';
import { buildApp } from '../src/server/app.ts';
import { MockProvider } from '../src/llm/mock.ts';
import { emptyFacts } from '../src/core/validate.ts';
import { findBannedWords, UNVERIFIED_BADGE } from '../src/core/presentation.ts';

// The first evaluation in a worker builds the lint context, which can exceed the 1 s default under load.
configure({ asyncUtilTimeout: 15000 });

let app: FastifyInstance;
const realFetch = globalThis.fetch;

beforeAll(async () => {
  const provider = new MockProvider([
    JSON.stringify({ ...emptyFacts(), age: 70, residence_state: 'Sample State', residence_years: 10, marital_status: 'widowed' }),
  ]);
  app = await buildApp({ providerResolver: () => ({ ok: true, provider }), state: 'Sample State' });
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const res = await app.inject({
      method: (init?.method ?? 'GET') as 'GET' | 'POST',
      url: String(url),
      payload: init?.body as string | undefined,
      headers: { 'content-type': 'application/json' },
    });
    return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
});
afterAll(async () => {
  globalThis.fetch = realFetch;
  await app.close();
});
afterEach(cleanup);

describe('the app, end to end in the browser', () => {
  it('type a paragraph, get three-valued results with a proof, answer follow-ups', async () => {
    const user = userEvent.setup();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    render(<App />);

    // header and disclaimer
    await screen.findByText(/Covers one state: Sample State/);
    expect(screen.getAllByText('Informational tool. Confirm with the issuing office.').length).toBeGreaterThan(0);
    expect(screen.getByText(/third-party language model/)).toBeTruthy();

    // 1. paragraph -> facts
    await user.type(screen.getByLabelText('Your text'), 'I am 70, widowed, I live in Sample State for ten years.');
    await user.click(screen.getByRole('button', { name: 'Read the facts from my text' }));
    const ageBox = (await screen.findByLabelText('age')) as HTMLInputElement;
    expect(ageBox.value).toBe('70');
    expect((screen.getByLabelText('yearly income (in rupees)') as HTMLInputElement).value).toBe('');

    // 2. check -> results for three schemes, all needs_info, all flagged unverified
    await user.click(screen.getByRole('button', { name: 'Check eligibility' }));
    const cards = await screen.findAllByRole('article');
    expect(cards).toHaveLength(3);
    for (const c of cards) {
      expect(c.getAttribute('data-tone')).toBe('unverified');
      expect(within(c).getAllByText(UNVERIFIED_BADGE).length).toBeGreaterThan(0);
      expect(findBannedWords(c.textContent ?? '')).toEqual([]);
    }
    const widow = screen.getByRole('article', { name: /Widow/ });
    expect(widow.getAttribute('data-outcome')).toBe('needs_info');
    expect(within(within(widow).getByRole('list', { name: 'Still needed:' })).getByText('yearly income (in rupees)')).toBeTruthy();

    // 3. open the proof for one scheme
    await user.click(within(widow).getByRole('button', { name: /Show how this was worked out/ }));
    const tree = within(widow).getByRole('tree');
    expect(within(tree).getAllByRole('treeitem').length).toBeGreaterThan(1);
    expect(within(tree).getAllByText(UNVERIFIED_BADGE).length).toBeGreaterThan(0);

    // 4. follow-up questions: only for missing facts
    const follow = screen.getByRole('region', { name: 'A few more questions' });
    expect(within(follow).getByText(/total income for one year/)).toBeTruthy();
    expect(within(follow).queryByText('How old are you? (in whole years)')).toBeNull(); // age is known

    // 5. answer -> re-evaluated
    await user.type(within(follow).getByLabelText(/total income for one year/), '40000');
    await user.click(within(follow).getByRole('button', { name: 'Update my result' }));
    await waitFor(() => {
      expect(screen.getByRole('article', { name: /Widow/ }).getAttribute('data-outcome')).toBe('eligible');
    });
    expect(screen.getByRole('article', { name: /Elderly/ }).getAttribute('data-outcome')).toBe('eligible');
    expect(screen.getByRole('article', { name: /Disability/ }).getAttribute('data-outcome')).toBe('needs_info');
    // what changed is shown in words, on the summary and on the card
    const changes = screen.getByRole('heading', { name: 'What changed' }).parentElement!;
    expect(changes.textContent).toMatch(/Sample Widow Pension \(UNVERIFIED SAMPLE\):\s*We need more information\s*to\s*Likely eligible/);
    expect(screen.getByRole('article', { name: /Widow/ }).className).toContain('is-changed');
    expect(screen.getByRole('article', { name: /Disability/ }).className).not.toContain('is-changed');
    // results are announced politely
    expect(document.querySelector('[aria-live="polite"]')!.textContent).toMatch(/Results updated: .*Changed: .*Widow/);
    // the stepper moved to Refine
    expect(screen.getByRole('navigation', { name: 'Progress' }).querySelector('[aria-current="step"]')!.textContent).toMatch(/Refine/);
    // even an eligible result stays flagged as a sample
    expect(screen.getByRole('article', { name: /Widow/ }).getAttribute('data-tone')).toBe('unverified');
    expect(within(screen.getByRole('article', { name: /Widow/ })).getByText('Sample rules. Not an official result.')).toBeTruthy();

    // nothing was written to browser storage
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
  });
});
