import type { DocumentInput, LlmProvider, VisionProvider } from './provider.ts';

/** Test provider. Returns queued raw strings in order. A queued Error is thrown instead. */
export class MockProvider implements LlmProvider {
  readonly name = 'mock';
  readonly calls: { system: string; user: string }[] = [];
  private readonly queue: (string | Error)[];

  constructor(responses: (string | Error)[]) {
    this.queue = [...responses];
  }

  async complete(req: { system: string; user: string }): Promise<string> {
    this.calls.push(req);
    const next = this.queue.shift();
    if (next === undefined) throw new Error('MockProvider has no more queued responses');
    if (next instanceof Error) throw next;
    return next;
  }
}

/** Test provider that can also "read" a document. Records the documents it was given. */
export class MockVisionProvider extends MockProvider implements VisionProvider {
  readonly documents: DocumentInput[] = [];

  async completeWithDocument(req: { system: string; user: string; document: DocumentInput }): Promise<string> {
    this.documents.push(req.document);
    return this.complete({ system: req.system, user: req.user });
  }
}
