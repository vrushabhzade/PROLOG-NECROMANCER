// Provider adapters register here. Choose one with LLM_PROVIDER.
// To add another: create src/llm/adapters/<name>.ts exporting an LlmProvider factory and register it below.
// An adapter must read only the key and settings it is given, and must not log requests or responses.
import { registerAdapter } from '../extractor.ts';
import { createOpenAiCompatible } from './openai-compatible.ts';

export function registerAllAdapters(): void {
  registerAdapter('openai-compatible', createOpenAiCompatible);
}
