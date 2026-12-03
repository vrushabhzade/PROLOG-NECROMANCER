import { useRef, useState, type DragEvent } from 'react';
import { IconUpload } from './Icons.tsx';

const ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf';

/** Read a file into base64 in memory. Nothing is stored. */
export function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error('read failed'));
    r.onload = () => {
      const s = String(r.result ?? '');
      const i = s.indexOf('base64,');
      i < 0 ? reject(new Error('read failed')) : resolve(s.slice(i + 'base64,'.length));
    };
    r.readAsDataURL(file);
  });
}

interface Props {
  maxBytes: number;
  busy: boolean;
  /** Called with the file's type and base64 content. The caller sends it and then drops it. */
  onDocument: (mimeType: string, dataBase64: string) => void;
}

/** Drop zone around the real file input. Click, keyboard (the input stays focusable) and drag-and-drop all work. */
export function DocumentUpload({ maxBytes, busy, onDocument }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const handle = async (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!ACCEPT.split(',').includes(file.type)) {
      setError('Please choose a PNG, JPEG, WebP or PDF file.');
      return;
    }
    if (file.size > maxBytes) {
      setError(`That file is too large. Please keep it under ${Math.floor(maxBytes / (1024 * 1024))} MB.`);
      return;
    }
    try {
      onDocument(file.type, await readAsBase64(file));
    } catch {
      setError('We could not read that file.');
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!busy) void handle(e.dataTransfer.files?.[0]);
  };

  return (
    <div className="upload">
      <div
        className={`dropzone${dragging ? ' is-dragging' : ''}${busy ? ' is-disabled' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={(e) => {
          // The label already opens the picker; a click elsewhere in the zone does the same.
          if (!busy && !(e.target as HTMLElement).closest('label, input')) input.current?.click();
        }}
      >
        <IconUpload size={28} className="dropzone-icon" />
        <label htmlFor="doc-file" className="dropzone-label">
          Or upload a photo or PDF of a document
        </label>
        <span id="doc-file-hint" className="dropzone-hint">
          Drag a file here, or click to choose. PNG, JPEG, WebP or PDF, up to {Math.floor(maxBytes / (1024 * 1024))} MB.
        </span>
        <input
          ref={input}
          id="doc-file"
          type="file"
          className="visually-hidden-input"
          accept={ACCEPT}
          disabled={busy}
          aria-describedby="doc-file-hint doc-file-privacy"
          onChange={async (e) => {
            const el = e.target;
            const file = el.files?.[0];
            el.value = ''; // forget the selection right away
            await handle(file);
          }}
        />
      </div>
      <p id="doc-file-privacy" className="privacy">
        The file is sent to a third-party language model service to read it. It is not saved on this server.
      </p>
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
    </div>
  );
}
