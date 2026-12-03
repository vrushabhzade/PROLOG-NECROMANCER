import { useRef, useState } from 'react';
import { IconMic } from './Icons.tsx';

// Minimal typing for the browser speech API. It is not in the default TypeScript DOM lib.
interface SpeechResultLike {
  0: { transcript: string };
  isFinal: boolean;
}
interface SpeechEventLike {
  results: ArrayLike<SpeechResultLike>;
}
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => RecognitionLike;

export function getRecognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

interface Props {
  /** Receives the recognised words. They go into the text box, where the user can edit them. */
  onTranscript: (text: string) => void;
  disabled?: boolean;
}

/**
 * Speech to text in the browser. This app never receives or stores audio.
 * Some browsers send audio to their own speech service, so the user is told.
 */
export function VoiceInput({ onTranscript, disabled }: Props) {
  const Ctor = getRecognitionCtor();
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<RecognitionLike | null>(null);
  if (!Ctor) return null; // not supported: the button is simply not shown

  const stop = () => rec.current?.stop();
  const start = () => {
    setError(null);
    const r = new Ctor();
    r.lang = 'en-IN';
    r.continuous = false;
    r.interimResults = false;
    r.onresult = (e) => {
      const words = Array.from(e.results)
        .filter((x) => x.isFinal)
        .map((x) => x[0].transcript.trim())
        .join(' ')
        .trim();
      if (words) onTranscript(words);
    };
    r.onerror = (e) => setError(e.error === 'not-allowed' ? 'Microphone access was not allowed.' : 'Speech input did not work. Please type instead.');
    r.onend = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  };

  return (
    <div className="voice">
      <button
        type="button"
        className={`mic-btn${listening ? ' is-listening' : ''}`}
        onClick={listening ? stop : start}
        disabled={disabled}
        aria-pressed={listening}
      >
        <span className="mic-icon" aria-hidden="true">
          <IconMic size={22} />
        </span>
        <span>{listening ? 'Stop listening' : 'Speak instead of typing'}</span>
      </button>
      {listening && (
        <span className="sr-only" role="status">
          Listening. Speak now.
        </span>
      )}
      <p className="privacy">
        Speech is turned into text by your browser. Some browsers send the audio to their own speech service. This app never
        receives or stores audio.
      </p>
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
    </div>
  );
}
