// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FactsEditor } from '../src/web/components/FactsEditor.tsx';
import { FollowUps } from '../src/web/components/FollowUps.tsx';
import { emptyFacts, type Facts } from '../src/core/validate.ts';
import { followUps } from '../src/core/followups.ts';

afterEach(cleanup);

function Editor({ initial, spy }: { initial: Facts; spy: (f: Facts) => void }) {
  const [facts, setFacts] = useState(initial);
  return (
    <FactsEditor
      facts={facts}
      onChange={(f) => {
        setFacts(f);
        spy(f);
      }}
    />
  );
}

describe('FactsEditor', () => {
  it('shows null as Unknown and lets the user fill and clear a field', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Editor initial={emptyFacts()} spy={spy} />);
    // An empty box carries one Unknown chip (linked to the box). Choice lists use their own Unknown option instead.
    const ageBox = screen.getByLabelText('age') as HTMLInputElement;
    const chip = document.getElementById(ageBox.getAttribute('aria-describedby')!)!;
    expect(chip.textContent).toBe('Unknown · not stated clearly');
    expect(ageBox.placeholder).not.toMatch(/unknown/i);
    // age, yearly income, state, years in state, disability percentage (the two choice lists get none)
    expect(screen.getAllByText('Unknown · not stated clearly')).toHaveLength(5);
    expect(document.querySelector('td.state')).toBeNull();
    const age = screen.getByLabelText('age') as HTMLInputElement;
    await user.type(age, '71');
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ age: 71 }));
    await user.clear(age);
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ age: null }));
  });

  it('rejects an invalid value with a message and keeps the previous valid value', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Editor initial={{ ...emptyFacts(), age: 40 }} spy={spy} />);
    const age = screen.getByLabelText('age') as HTMLInputElement;
    await user.clear(age);
    spy.mockClear();
    await user.type(age, '200'); // above the maximum of 130
    expect(screen.getByRole('alert').textContent).toMatch(/whole number from 0 to 130/);
    // 2 and 20 were valid on the way; 200 was not. The last committed value is 20, not 200.
    const committed = spy.mock.calls.map((c) => (c[0] as Facts).age);
    expect(committed).not.toContain(200);
    expect(committed[committed.length - 1]).toBe(20);
  });

  it('lets the user pick a choice and set each document to has, does not have, or unknown', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Editor initial={emptyFacts()} spy={spy} />);
    await user.selectOptions(screen.getByLabelText('marital status'), 'widowed');
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ marital_status: 'widowed' }));

    // One segmented control per document: Has it, Doesn't have, Unknown.
    const cert = screen.getByRole('radiogroup', { name: 'disability certificate' });
    expect(cert.id).toBe('doc-disability_certificate');
    expect((within(cert).getByLabelText('Unknown') as HTMLInputElement).checked).toBe(true);
    await user.click(within(cert).getByLabelText('Has it'));
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ documents_held: ['disability_certificate'], documents_not_held: null }));
    await user.click(within(cert).getByLabelText("Doesn't have"));
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ documents_held: null, documents_not_held: ['disability_certificate'] }));
    await user.click(within(cert).getByLabelText('Unknown'));
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ documents_held: null, documents_not_held: null }));
  });
});

const decisions = [{ missingFacts: ['age', 'annual_income', 'documents_held'] as never[], missingDocuments: ['disability_certificate'] }];

function Follow({ onSubmit, onSkipSpy }: { onSubmit: (next: Facts) => void; onSkipSpy?: (f: string) => void }) {
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  return (
    <FollowUps
      followUps={followUps(decisions)}
      facts={emptyFacts()}
      skipped={skipped}
      onSkip={(f) => {
        onSkipSpy?.(f);
        setSkipped((s) => new Set(s).add(f));
      }}
      onUnskipAll={() => setSkipped(new Set())}
      onSubmit={onSubmit}
    />
  );
}

describe('FollowUps', () => {
  it('renders nothing when there is nothing missing', () => {
    const { container } = render(
      <FollowUps followUps={[]} facts={emptyFacts()} skipped={new Set()} onSkip={() => {}} onUnskipAll={() => {}} onSubmit={() => {}} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('asks one question per missing fact and no others', () => {
    render(<Follow onSubmit={() => {}} />);
    expect(screen.getByText('How old are you? (in whole years)')).toBeTruthy();
    expect(screen.getByText(/total income for one year/)).toBeTruthy();
    expect(screen.getByText(/^Do you have a disability certificate\?/)).toBeTruthy();
    expect(screen.queryByText(/marital status/i)).toBeNull();
  });

  it('submits only the answered fields', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Follow onSubmit={onSubmit} />);
    const update = screen.getByRole('button', { name: 'Update my result' }) as HTMLButtonElement;
    expect(update.disabled).toBe(true);
    await user.type(screen.getByLabelText('How old are you? (in whole years)'), '64');
    expect(update.disabled).toBe(false);
    await user.click(update);
    expect(onSubmit).toHaveBeenCalledWith({ ...emptyFacts(), age: 64 });
  });

  it('an invalid answer shows a message, is not submitted, and the field stays unanswered', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Follow onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText('How old are you? (in whole years)'), '-5');
    expect(screen.getByRole('alert').textContent).toMatch(/whole number/);
    const update = screen.getByRole('button', { name: 'Update my result' }) as HTMLButtonElement;
    expect(update.disabled).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('a skipped question is hidden, stays unanswered, and can be shown again', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const skipSpy = vi.fn();
    render(<Follow onSubmit={onSubmit} onSkipSpy={skipSpy} />);
    await user.click(screen.getAllByRole('button', { name: 'Skip' })[0]);
    expect(skipSpy).toHaveBeenCalledWith('age');
    expect(screen.queryByText('How old are you? (in whole years)')).toBeNull();
    expect(screen.getByText(/You skipped 1 question\./)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Update my result' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Show them again' }));
    expect(screen.getByText('How old are you? (in whole years)')).toBeTruthy();
  });
  it('a yes or no document answer is applied to the right list', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Follow onSubmit={onSubmit} />);
    const q = screen.getByRole('group', { name: /^Do you have a disability certificate\?/ });
    await user.click(within(q).getByLabelText('No'));
    await user.click(screen.getByRole('button', { name: 'Update my result' }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ documents_held: [], documents_not_held: ['disability_certificate'] }));
  });
});