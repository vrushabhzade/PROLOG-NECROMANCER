---
inclusion: always
---
# Rules are the source of truth

- Eligibility logic lives only in `rules/*.pl` and `engine/core.pl`.
- TypeScript passes data in and out of Prolog. It never compares a fact to a threshold or picks an outcome.
- The LLM only turns text into the fixed fact JSON (`schema/facts.schema.json`). It never sees rules, thresholds or scheme criteria, and it never returns a decision.
- Prompts must not contain rule text, parameter names or numbers from `rules/`.
- Every outcome must carry a proof tree from the engine. Do not render an outcome without one.
- Every rule needs `rule_text` and `rule_source`. An empty source means the rule is UNVERIFIED and the UI shows the "UNVERIFIED RULE" badge.
- Never present an unverified rule's result as official.
