import type { FactName } from '../generated/fields.ts';

export const DISCLAIMER = 'Informational tool. Confirm with the issuing office.' as const;

export type Outcome = 'eligible' | 'not_eligible' | 'needs_info';
export type Status = 'pass' | 'fail' | 'unknown';
export type Verification = 'verified' | 'unverified';

export interface SourceRecord {
  document: string;
  section: string;
  date: string;
}

export type NodeKind =
  | 'scheme'
  | 'rule'
  | 'clause'
  | 'comparison'
  | 'document'
  | 'applicant_fact'
  | 'rule_param'
  | 'user'
  | 'missing_fact';

export interface FactUsed {
  name: string;
  value: unknown;
  origin: 'applicant' | 'rule';
}

export interface ProofNode {
  kind: NodeKind;
  /** Pretty-printed goal for display, for example "70 >= 60". */
  goal: string;
  status: Status;
  /** Present on kind 'rule'. */
  ruleId?: string;
  /** Plain-language rule description. Present on kind 'rule'. */
  text?: string;
  factsUsed: FactUsed[];
  /** Missing applicant facts, on 'clause', 'rule', 'scheme' and 'missing_fact' nodes. */
  missing?: FactName[];
  /** Document ids the rules ask about that the text did not mention. */
  missingDocuments?: string[];
  /** On 'document' nodes: the document and whether the applicant said they have it. */
  document?: { id: string; status: 'held' | 'not_held' };
  /** On 'comparison' nodes: the two values and the operator, for plain-language display. */
  comparison?: { op: string; left: unknown; right: unknown };
  /** Present on kind 'rule'. Fields may be empty strings. */
  source?: SourceRecord;
  /** True when the rule's source has any empty field. Present on kind 'rule'. */
  unverified?: boolean;
  children: ProofNode[];
}

export interface Decision {
  scheme: string;
  label: string;
  outcome: Outcome;
  missingFacts: FactName[];
  /** Document ids still unknown. When non-empty, missingFacts includes 'documents_held'. */
  missingDocuments: string[];
  verification: Verification;
  /** Required. An outcome without a proof is never produced or rendered. */
  proof: ProofNode;
  disclaimer: typeof DISCLAIMER;
}

export interface RuleFileError {
  file: string;
  issues: string[];
}

export type DocStatus = 'held' | 'not_held' | 'unknown';

/** One document a scheme's rules look at, and whether the applicant said they hold it. */
export interface ChecklistItem {
  scheme: string;
  document: string;
  status: DocStatus;
}

export interface EvaluationResult {
  decisions: Decision[];
  /** Rule files that failed to parse or lint. Schemes from these files are not evaluated. */
  ruleErrors: RuleFileError[];
  /** Documents named in the rules, from the rule files only. */
  checklist: ChecklistItem[];
}
