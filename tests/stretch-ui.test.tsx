// @vitest-environment jsdom
// Stretch features in the browser: voice input (R12.2), document upload (R12.1), checklist (R12.3).
import { describe, it, expect, afterEach, afterAll, beforeAll, vi } from 'vitest';
import { render, screen, cleanup, within, waitFor, configure } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FastifyInstance } from 'fastify';
import { App } from '../src/web/App.tsx';
import { VoiceInput } from '../src/web/components/VoiceInput.tsx';
import { Checklist } from '../src/web/components/Checklist.tsx';
import { InputPanel } from '../src/web/components/InputPanel.tsx';
import { buildApp } from '../src/server/app.ts';
import { MockVisionProvider } from '../src/llm/mock.ts';
import { emptyFacts } from '../src/core/validate.ts';
import { UNVERIFIED_BADGE } from '../src/core/presentation.ts';
import { evalReal, evalFixture } from './helpers.ts';

// The first evaluation in a worker builds the lint context, which can exceed the 1 s default under load.
configure({ asyncUtilTimeout: 15000 });

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).SpeechRecognition;
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
});

class FakeRecognition {
  static last: FakeRecognition | null = null;
  lang = '';
  continuous = true;
  interimResults = true;
  onresult: ((e: { results: { 0: { transcript: string }; isFinal: boolean }[] }) => void) | null = null;
  onerror: ((e: { error?: string }) => void) | null = null;
  onend: (() => void) | null = null;
  started = false;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {
    this.started = true;
  }
  stop() {
    this.started = false;
    this.onend?.();
  }
}

describe('voice input', () => {
  it('shows no button when the browser has no speech recognition', () => {
    render(<VoiceInput onTranscript={() => {}} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('turns speech into text for the text box, in the browser only', async () => {
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition = FakeRecognition;
    const user = userEvent.setup();
    const heard = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<VoiceInput onTranscript={heard} />);
    await user.click(screen.getByRole('button', { name: 'Speak instead of typing' }));
    const rec = FakeRecognition.last!;
    expect(rec.started).toBe(true);
    expect(rec.continuous).toBe(false);
    expect(screen.getByRole('button', { name: 'Stop listening' }).getAttribute('aria-pressed')).toBe('true');

    rec.onresult?.({ results: [{ 0: { transcript: ' I am seventy ' }, isFinal: true }, { 0: { transcript: 'ignore me' }, isFinal: false }] });
    expect(heard).toHaveBeenCalledWith('I am seventy');

    rec.onend?.();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Speak instead of typing' })).toBeTruthy());
    expect(fetchSpy).not.toHaveBeenCalled(); // nothing is sent anywhere by this component
    fetchSpy.mockRestore();
  });

  it('tells the user how audio is handled', () => {
    (window as unknown as Record<string, unknown>).SpeechRecognition = FakeRecognition;
    render(<VoiceInput onTranscript={() => {}} />);
    expect(screen.getByText(/never receives or stores audio/)).toBeTruthy();
    expect(screen.getByText(/send the audio to their own speech service/)).toBeTruthy();
  });

  it('shows a plain message when the microphone is blocked', async () => {
    (window as unknown as Record<string, unknown>).SpeechRecognition = FakeRecognition;
    const user = userEvent.setup();
    render(<VoiceInput onTranscript={() => {}} />);
    await user.click(screen.getByRole('button'));
    FakeRecognition.last!.onerror?.({ error: 'not-allowed' });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/Microphone access was not allowed/);
  });

  it('appends the spoken words to the text box, where the user can edit them', async () => {
    (window as unknown as Record<string, unknown>).SpeechRecognition = FakeRecognition;
    const user = userEvent.setup();
    let text = 'I am a widow.';
    const { rerender } = render(
      <InputPanel text={text} onText={(t) => (text = t)} onExtract={() => {}} onManual={() => {}} busy={false} maxChars={4000} extractionConfigured privacyNotice="n" error={null} />,
    );
    await user.click(screen.getByRole('button', { name: 'Speak instead of typing' }));
    FakeRecognition.last!.onresult?.({ results: [{ 0: { transcript: 'I live in Sample State' }, isFinal: true }] });
    expect(text).toBe('I am a widow. I live in Sample State');
    rerender(
      <InputPanel text={text} onText={() => {}} onExtract={() => {}} onManual={() => {}} busy={false} maxChars={4000} extractionConfigured privacyNotice="n" error={null} />,
    );
    expect((screen.getByLabelText('Your text') as HTMLTextAreaElement).value).toBe('I am a widow. I live in Sample State');
  });
});

describe('checklist panel', () => {
  it('lists documents per scheme with plain status text and the sample-rules note', async () => {
    const r = await evalReal({ documents_held: ['age_proof'], documents_not_held: ['disability_certificate'] });
    render(<Checklist checklist={r.checklist} decisions={r.decisions} />);
    const li = screen.getByText('disability certificate').closest('li')!;
    expect(li.getAttribute('data-status')).toBe('not_held');
    expect(li.textContent).toMatch(/You said you do not have this/);
    expect(li.textContent).toMatch(/certificate that states the person's disability/);
    // The badge is shown once, on the result card; the checklist keeps only the short note.
    expect(screen.queryByText(UNVERIFIED_BADGE)).toBeNull();
    expect(screen.getByText('Sample rules. Not an official result.')).toBeTruthy();
  });

  it('shows "Not known yet" for unknown and "You have this" for held', async () => {
    const unknown = await evalReal({});
    const { unmount } = render(<Checklist checklist={unknown.checklist} decisions={unknown.decisions} />);
    expect(screen.getByText(/Not known yet/)).toBeTruthy();
    unmount();
    const held = await evalReal({ documents_held: ['disability_certificate'] });
    render(<Checklist checklist={held.checklist} decisions={held.decisions} />);
    expect(screen.getByText(/You have this/)).toBeTruthy();
  });

  it('renders nothing when no rule names a document', () => {
    const { container } = render(<Checklist checklist={[]} decisions={[]} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows no unverified badge for a scheme whose rules all have sources', async () => {
    const d = await evalFixture({ documents_held: [] });
    // fx_docs has an empty source, so it is unverified. Build a verified view from fx_verified instead.
    render(<Checklist checklist={[{ scheme: 'fx_verified', document: 'income_proof', status: 'held' }]} decisions={[d.fx_verified]} />);
    expect(screen.queryByText('Sample rules. Not an official result.')).toBeNull();
  });
});

describe('document upload in the app', () => {
  let app: FastifyInstance;
  let provider: MockVisionProvider;
  const realFetch = globalThis.fetch;
  const fetched: { url: string; body: string }[] = [];

  beforeAll(async () => {
    provider = new MockVisionProvider([
      JSON.stringify({ ...emptyFacts(), age: 68, residence_state: 'Sample State', documents_held: ['age_proof'] }),
    ]);
    app = await buildApp({ providerResolver: () => ({ ok: true, provider }), state: 'Sample State' });
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      fetched.push({ url: String(url), body: String(init?.body ?? '') });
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

  it('upload a photo, see the extracted facts, check, and see the checklist', async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<App />);
    const input = (await screen.findByLabelText('Or upload a photo or PDF of a document')) as HTMLInputElement;
    expect(screen.getByText(/sent to a third-party language model service to read it/)).toBeTruthy();

    await user.upload(input, new File([new Uint8Array([1, 2, 3, 4])], 'photo.png', { type: 'image/png' }));
    const age = (await screen.findByLabelText('age')) as HTMLInputElement;
    expect(age.value).toBe('68');
    expect(provider.documents).toHaveLength(1);
    expect(provider.documents[0].mimeType).toBe('image/png');
    expect(provider.documents[0].dataBase64).toBe(Buffer.from([1, 2, 3, 4]).toString('base64'));
    expect(input.value).toBe(''); // the selection is forgotten

    await user.click(screen.getByRole('button', { name: 'Check eligibility' }));
    const panel = await screen.findByRole('region', { name: 'Documents to have ready' });
    expect(within(panel).getByText('disability certificate')).toBeTruthy();
    expect(within(panel).getByText(/Not known yet|You said you do not have this/)).toBeTruthy();

    // the document went only to the extract-document route, once
    expect(fetched.filter((f) => f.url === '/api/extract-document')).toHaveLength(1);
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it('rejects a file of the wrong type in the browser, without calling the server', async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<App />);
    const input = (await screen.findByLabelText('Or upload a photo or PDF of a document')) as HTMLInputElement;
    const before = fetched.length;
    await user.upload(input, new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/PNG, JPEG, WebP or PDF/);
    expect(fetched.length).toBe(before);
  });

  it('rejects a file over the size limit in the browser', async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<App />);
    const input = (await screen.findByLabelText('Or upload a photo or PDF of a document')) as HTMLInputElement;
    const big = new File([new Uint8Array(6 * 1024 * 1024)], 'big.pdf', { type: 'application/pdf' });
    await user.upload(input, big);
    expect((await screen.findByRole('alert')).textContent).toMatch(/too large/);
  });

  it('hides the upload control when the provider cannot read documents', async () => {
    const textOnly = await buildApp({
      providerResolver: () => ({ ok: true, provider: { name: 'text', complete: async () => '{}' } }),
      state: 'Sample State',
    });
    const saved = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL) => {
      const res = await textOnly.inject({ method: 'GET', url: String(url) });
      return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    render(<App />);
    await screen.findByText(/Covers one state/);
    expect(screen.queryByLabelText('Or upload a photo or PDF of a document')).toBeNull();
    globalThis.fetch = saved;
    await textOnly.close();
  });
});
