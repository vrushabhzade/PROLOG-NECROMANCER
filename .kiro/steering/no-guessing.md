---
inclusion: always
---
# No guessing

- Use `null` over a guess. `null` means "unknown" and leads to a follow-up question.
- Never fill a missing fact with a default, an estimate or an inferred value.
- Never write legal thresholds, dates, section numbers, scheme names or document names from memory. Do not fabricate them.
- Placeholder rule values must be labeled `UNVERIFIED` in a comment, and the rule's `rule_source` must stay empty until the user fills it from an official government order.
- If a fact in the user's text is ambiguous or contradicts itself, extract `null` for it.
- If you are unsure about a legal value, ask the user.
