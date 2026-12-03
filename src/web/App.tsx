import { useEffect, useState } from 'react';
import { api, type ConfigResponse, type EvaluateResponse } from './api.ts';
import { emptyFacts, type Facts } from '../core/validate.ts';
import { OUTCOME_LABEL } from '../core/labels.ts';
import { InputPanel } from './components/InputPanel.tsx';
import { FactsEditor } from './components/FactsEditor.tsx';
import { ResultCard } from './components/ResultCard.tsx';
import { FollowUps } from './components/FollowUps.tsx';
import { Checklist } from './components/Checklist.tsx';
import { Stepper } from './components/Stepper.tsx';
import { FactsSkeleton } from './components/Skeleton.tsx';
import { ResultsSummary, outcomeChanges, type OutcomeChange } from './components/ResultsSummary.tsx';
import { IconMoon, IconSpark, IconSun } from './components/Icons.tsx';

type Theme = 'light' | 'dark';
const initialTheme = (): Theme =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

// State lives in memory only. Nothing is written to browser storage (the theme choice included).
export function App() {
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [text, setText] = useState('');
  const [facts, setFacts] = useState<Facts | null>(null);
  const [result, setResult] = useState<EvaluateResponse | null>(null);
  const [stale, setStale] = useState(false);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [busyKind, setBusyKind] = useState<'extract' | 'evaluate' | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [changes, setChanges] = useState<OutcomeChange[]>([]);
  const [refined, setRefined] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const busy = busyKind !== null;

  useEffect(() => {
    api.config().then((r) => {
      if (r.ok) setConfig(r.data);
    });
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const startOver = (f: Facts) => {
    setFacts(f);
    setResult(null);
    setSkipped(new Set());
    setStale(false);
    setChanges([]);
    setRefined(false);
  };

  const extract = async () => {
    setBusyKind('extract');
    setInputError(null);
    const r = await api.extract(text);
    setBusyKind(null);
    if (!r.ok) {
      setInputError(r.error.message);
      return;
    }
    startOver(r.data.facts);
  };

  const extractDocument = async (mimeType: string, dataBase64: string) => {
    setBusyKind('extract');
    setInputError(null);
    const r = await api.extractDocument(mimeType, dataBase64);
    setBusyKind(null);
    if (!r.ok) {
      setInputError(r.error.message);
      return;
    }
    startOver(r.data.facts);
  };

  const check = async (f: Facts) => {
    setBusyKind('evaluate');
    setEvalError(null);
    const r = await api.evaluate(f);
    setBusyKind(null);
    if (!r.ok) {
      setEvalError(r.error.message);
      return;
    }
    const diff = result ? outcomeChanges(result.decisions, r.data.decisions) : [];
    setChanges(diff);
    setResult(r.data);
    setStale(false);
    const counts = (['eligible', 'not_eligible', 'needs_info'] as const)
      .map((o) => [o, r.data.decisions.filter((d) => d.outcome === o).length] as const)
      .filter(([, n]) => n > 0)
      .map(([o, n]) => `${n} ${OUTCOME_LABEL[o].toLowerCase()}`);
    const changed = diff.map((c) => `${c.label}: ${OUTCOME_LABEL[c.from]} to ${OUTCOME_LABEL[c.to]}`);
    setAnnouncement(`Results ${result ? 'updated' : 'ready'}: ${counts.join(', ')}.${changed.length ? ` Changed: ${changed.join('. ')}.` : ''}`);
  };

  const changeFacts = (next: Facts) => {
    setFacts(next);
    if (result) setStale(true);
  };

  const submitAnswers = (next: Facts) => {
    setFacts(next);
    setRefined(true);
    void check(next);
  };

  const hasFollowUps = !!result && result.followUps.length > 0;
  const current = !facts ? 0 : !result ? 1 : refined ? 3 : 2;
  const steps = [
    { label: 'Describe', target: 'input-heading' },
    { label: 'Review facts', target: facts ? 'facts-heading' : undefined },
    { label: 'Results', target: result ? 'results-heading' : undefined },
    { label: 'Refine', target: hasFollowUps ? 'followups-heading' : result ? 'results-heading' : undefined },
  ];
  const changedFrom = new Map(changes.map((c) => [c.scheme, c.from]));

  return (
    <div className="app">
      <a className="skip-link" href="#input-heading">Skip to the form</a>
      <header className="site-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <IconSpark size={26} />
          </span>
          <div>
            <h1>Prolog Necromancer</h1>
            <p className="tagline">Plain facts in, a checkable answer out.</p>
          </div>
          <button
            type="button"
            className="btn btn-icon theme-toggle"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? <IconSun size={20} /> : <IconMoon size={20} />}
            <span className="sr-only">Dark theme</span>
          </button>
        </div>
        <p className="disclaimer-top">Informational tool. Confirm with the issuing office.</p>
        {config && <p className="state-chip">Covers one state: {config.state}.</p>}
      </header>

      <Stepper steps={steps} current={current} />

      <main>
        <InputPanel
          text={text}
          onText={setText}
          onExtract={extract}
          onManual={() => startOver(emptyFacts())}
          busy={busy}
          maxChars={config?.maxInputChars ?? 4000}
          extractionConfigured={config?.extractionConfigured ?? true}
          documentConfigured={config?.documentExtractionConfigured ?? false}
          maxDocumentBytes={config?.maxDocumentBytes}
          onDocument={extractDocument}
          privacyNotice={config?.privacyNotice ?? 'The text you type is sent to a third-party language model service.'}
          error={inputError}
        />

        {busyKind === 'extract' && <FactsSkeleton />}

        {facts && busyKind !== 'extract' && (
          <>
            <FactsEditor facts={facts} onChange={changeFacts} />
            <div className="actions actions-sticky">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void check(facts)}
                disabled={busy}
                aria-busy={busyKind === 'evaluate'}
              >
                {busyKind === 'evaluate' && <span className="spinner" aria-hidden="true" />}
                Check eligibility
              </button>
            </div>
            {evalError && <div role="alert" className="error">{evalError}</div>}
          </>
        )}

        <p className="sr-only" aria-live="polite" role="status">
          {announcement}
        </p>

        {result && (
          <section aria-labelledby="results-heading" className="panel results">
            <div className="panel-head">
              <span className="step-kicker">Step 3</span>
              <h2 id="results-heading">Results</h2>
            </div>
            <ResultsSummary decisions={result.decisions} changes={changes} />
            {stale && <p className="note">You changed the facts. Press "Check eligibility" to update these results.</p>}
            {result.ruleErrors.length > 0 && (
              <div role="alert" className="error">
                Some rule files could not be used: {result.ruleErrors.map((e) => e.file).join(', ')}.
              </div>
            )}
            <div className="result-list">
              {result.decisions.map((d) => (
                <ResultCard key={d.scheme} decision={d} changedFrom={changedFrom.get(d.scheme)} />
              ))}
            </div>
          </section>
        )}

        {result && (
          <>
            <FollowUps
              followUps={result.followUps}
              facts={facts ?? emptyFacts()}
              skipped={skipped}
              busy={busy}
              onSkip={(f) => setSkipped((s) => new Set(s).add(f))}
              onUnskipAll={() => setSkipped(new Set())}
              onSubmit={submitAnswers}
            />
            <Checklist checklist={result.checklist ?? []} decisions={result.decisions} />
          </>
        )}
      </main>

      <footer className="site-footer">
        <p>Informational tool. Confirm with the issuing office.</p>
      </footer>
    </div>
  );
}
