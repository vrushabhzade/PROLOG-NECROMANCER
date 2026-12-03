import { VoiceInput } from './VoiceInput.tsx';
import { DocumentUpload } from './DocumentUpload.tsx';
import { IconSpark } from './Icons.tsx';

interface Props {
  text: string;
  onText: (t: string) => void;
  onExtract: () => void;
  onManual: () => void;
  busy: boolean;
  maxChars: number;
  extractionConfigured: boolean;
  documentConfigured?: boolean;
  maxDocumentBytes?: number;
  onDocument?: (mimeType: string, dataBase64: string) => void;
  privacyNotice: string;
  error: string | null;
}

export function InputPanel({
  text, onText, onExtract, onManual, busy, maxChars, extractionConfigured,
  documentConfigured, maxDocumentBytes, onDocument, privacyNotice, error,
}: Props) {
  const near = text.length > maxChars * 0.9;
  return (
    <section aria-labelledby="input-heading" className="panel">
      <div className="panel-head">
        <span className="step-kicker">Step 1</span>
        <h2 id="input-heading">Tell us about the person</h2>
        <p className="lead">Write in your own words. For example: age, income, where they live, family situation.</p>
      </div>

      <label htmlFor="free-text" className="field-label">Your text</label>
      <textarea
        id="free-text"
        className="big-textarea"
        rows={7}
        maxLength={maxChars}
        value={text}
        aria-describedby="free-text-count free-text-privacy"
        placeholder="For example: My aunt is 64 and a widow. She has lived in our state for 12 years…"
        onChange={(e) => onText(e.target.value)}
      />
      <div className="textarea-foot">
        <span id="free-text-count" className={`count${near ? ' is-near' : ''}`}>
          {text.length} / {maxChars}
        </span>
      </div>
      <p id="free-text-privacy" className="privacy">{privacyNotice}</p>

      <div className="input-tools">
        <VoiceInput disabled={busy} onTranscript={(w) => onText(`${text} ${w}`.trim().slice(0, maxChars))} />
      </div>

      {!extractionConfigured && (
        <p className="note">Reading text is not set up on this server. You can enter the facts by hand instead.</p>
      )}

      <div className="actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={onExtract}
          disabled={busy || !extractionConfigured || text.trim() === ''}
        >
          <IconSpark size={20} />
          <span>{busy ? 'Reading…' : 'Read the facts from my text'}</span>
        </button>
        <button type="button" className="btn-link" onClick={onManual} disabled={busy}>
          Enter facts by hand
        </button>
      </div>

      {documentConfigured && onDocument && (
        <DocumentUpload maxBytes={maxDocumentBytes ?? 5 * 1024 * 1024} busy={busy} onDocument={onDocument} />
      )}
      {error && <div role="alert" className="error">{error}</div>}
    </section>
  );
}
