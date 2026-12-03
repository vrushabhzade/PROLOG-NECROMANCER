/**
 * The only thing an LLM provider can do: turn a prompt into a raw string.
 * It returns text, not facts and not decisions. The Extractor parses and validates that text.
 */
export interface LlmProvider {
  readonly name: string;
  complete(req: { system: string; user: string }): Promise<string>;
}

export interface DocumentInput {
  mimeType: string;
  /** Base64 of the file bytes, without a data: prefix. Held in memory only. */
  dataBase64: string;
}

/** A provider that can also read an image or PDF. Optional: only vision-capable adapters implement it. */
export interface VisionProvider extends LlmProvider {
  completeWithDocument(req: { system: string; user: string; document: DocumentInput }): Promise<string>;
}

export function isVisionProvider(p: LlmProvider): p is VisionProvider {
  return typeof (p as Partial<VisionProvider>).completeWithDocument === 'function';
}

/** Thrown by an adapter factory when its settings are missing or unsafe. The message is shown to the user, so it must never contain a key. */
export class AdapterConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdapterConfigError';
  }
}