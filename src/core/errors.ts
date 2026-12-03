import type { FieldError } from './validate.ts';

export class InvalidFactsError extends Error {
  readonly errors: FieldError[];
  constructor(errors: FieldError[]) {
    super('Facts do not match the fact schema');
    this.name = 'InvalidFactsError';
    this.errors = errors;
  }
}

export class RuleLoadError extends Error {
  readonly file: string;
  constructor(file: string, message: string) {
    super(`${file}: ${message}`);
    this.name = 'RuleLoadError';
    this.file = file;
  }
}

export class EngineLimitError extends Error {
  constructor() {
    super('The rule engine stopped because the step limit was exceeded');
    this.name = 'EngineLimitError';
  }
}

export class EngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EngineError';
  }
}
