// Deterministic plain-language text from a proof tree. No LLM. Browser-safe.
import { DISCLAIMER, type Decision, type ProofNode } from './types.ts';
import { OPERATOR_WORDS, OUTCOME_LABEL, STATUS_LABEL, documentLabel, fieldLabel, formatValue } from './labels.ts';
import { presentRule, present } from './presentation.ts';

function line(depth: number, text: string): string {
  return `${'  '.repeat(depth)}- ${text}`;
}

/** "the rule's minimum age" style name for a rule parameter or host value. */
function paramName(name: string): string {
  return name.replace(/_/g, ' ');
}

function missingText(n: ProofNode): string {
  if (n.missingDocuments && n.missingDocuments.length > 0) {
    return `We need to know: whether you have a ${n.missingDocuments.map(documentLabel).join(', ')}.`;
  }
  return `We need to know: ${fieldLabel(n.missing?.[0] ?? n.goal)}.`;
}

export function describeNode(n: ProofNode): string {
  const status = STATUS_LABEL[n.status];
  switch (n.kind) {
    case 'scheme':
      return `${n.text ?? n.goal}: ${status}`;
    case 'rule': {
      const r = presentRule(n);
      const src = r.badge ? `${r.badge}. ${r.citation}` : `Source: ${r.citation}`;
      return `${n.text ?? n.ruleId}: ${status}. ${src}.`;
    }
    case 'clause':
      return `${n.goal}: ${status}`;
    case 'applicant_fact': {
      const f = n.factsUsed[0];
      return f ? `You told us: ${fieldLabel(f.name)} = ${formatValue(f.value)}. ${status}.` : `${n.goal}: ${status}.`;
    }
    case 'comparison': {
      const c = n.comparison;
      const words = c ? OPERATOR_WORDS[c.op] : undefined;
      const result = n.status === 'pass' ? 'Yes' : 'No';
      return c && words ? `Check: ${formatValue(c.left)} ${words} ${formatValue(c.right)}. ${result}.` : `Check ${n.goal}: ${result}.`;
    }
    case 'document': {
      const d = n.document;
      if (!d) return `${n.goal}: ${status}.`;
      return d.status === 'held'
        ? `You told us you have a ${documentLabel(d.id)}. ${status}.`
        : `You told us you do not have a ${documentLabel(d.id)}. ${status}.`;
    }
    case 'rule_param': {
      const f = n.factsUsed[0];
      return f ? `The rule uses ${paramName(f.name)} = ${formatValue(f.value)}.` : `The rule uses ${n.goal}.`;
    }
    case 'missing_fact':
      return missingText(n);
    default:
      return `${n.goal}: ${status}`;
  }
}

export function explainNode(n: ProofNode, depth = 0): string {
  return [line(depth, describeNode(n)), ...n.children.map((c) => explainNode(c, depth + 1))].join('\n');
}

export function explainDecision(d: Decision): string {
  const p = present(d);
  const head = [`${d.label}: ${OUTCOME_LABEL[d.outcome]}.`];
  if (p.note) head.push(`${p.badge}. ${p.note}`);
  const needs = d.missingFacts
    .filter((m) => m !== 'documents_held' || d.missingDocuments.length === 0)
    .map(fieldLabel);
  if (d.missingDocuments.length > 0) needs.push(`whether you have a ${d.missingDocuments.map(documentLabel).join(', ')}`);
  if (needs.length > 0) head.push(`We still need: ${needs.join(', ')}.`);
  head.push('', 'How this was worked out:', explainNode(d.proof));
  head.push('', DISCLAIMER);
  return head.join('\n');
}

// Exported for tests that need a value format shared with the UI.
export { formatValue };
