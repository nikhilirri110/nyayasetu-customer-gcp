---
name: clause-library
description: Standard contract clauses (boilerplate, confidentiality, indemnity, liability, IP, termination, payment, warranties, insurance, restrictive covenants, data protection, arbitration and governing-law variants) with negotiation notes. Use when drafting or revising an agreement and a standard clause is needed.
---

# Clause Library

Fifty-plus vetted clauses live in `clauses/*.md`, grouped by family. Each entry has an
`id`, a description, tags, the clause text, optional variants (mutual / one-sided /
jurisdiction-specific), and a "When to use / negotiation notes" line where the choice
matters. Treat every clause as a starting point to be conformed to the agreement —
never as text to paste unchanged.

## Finding a clause

1. Read `clauses/INDEX.md` once — one line per clause with its id, file, and purpose.
   That is usually enough to pick the right one.
2. Open the file and jump to the `## Name` heading. Read the variants and the
   negotiation notes before choosing.
3. To search by concept instead, `Grep` the `clauses/` folder for a term
   (`indemnif`, `sub-processor`, `SIAC`, `change of control`). Tags are included in the
   text so synonyms hit.

Files: `boilerplate.md`, `confidentiality.md`, `dispute-resolution.md`,
`arbitration-and-governing-law-variants.md`, `force-majeure.md`, `governing-law.md`,
`indemnification.md`, `intellectual-property.md`, `limitation-of-liability.md`,
`termination.md`, `payment-and-commercial.md`, `warranties-insurance-and-risk.md`,
`restrictive-covenants-and-data.md`.

## Adapting a clause (do this every time)

- **Defined terms.** Conform capitalized terms to the agreement's definitions section.
  A clause that says "Provider" and "Customer" goes into an agreement that says
  "Licensor" and "Licensee" only after every instance is changed, and only if the
  definitions actually match (a "Party" that includes affiliates is not the same term
  as one that does not).
- **Cross-references.** Replace `Section [PAYMENT]`-style brackets with the real section
  numbers, and add the clause to any list that must mention it (survival, order of
  precedence, exclusive remedies).
- **Party posture.** Pick the mutual or one-sided variant deliberately. A one-sided
  clause drafted for the counterparty is a drafting error, not a negotiation position.
- **Governing law.** Restrictive covenants, liability caps, interest rates, and
  arbitration seats are jurisdiction-sensitive. The notes flag the common traps; confirm
  the current rule with the case-law researchers when the point is decisive rather than
  relying on the note alone.
- **Interaction with existing text.** Before inserting, read the agreement's existing
  provisions on the same subject. Two limitation-of-liability clauses, or an arbitration
  clause next to an exclusive-jurisdiction clause, produce an ambiguity that a court will
  resolve against the drafter.
- **Placeholders.** Fill every bracketed value you know. Leave `[BRACKETED]` placeholders
  only for facts the user must supply, and list them in your final message.

## What the library is not

- Not a substitute for the deal's own terms. The operative commercial provisions
  (scope, deliverables, fees, service levels) are always drafted from the matter's facts.
- Not authority. A clause's negotiation note is drafting guidance, not a legal
  conclusion; do not cite it as law.
- Not exhaustive. When a needed clause is missing, draft it in the same register
  (defined terms, numbered sub-clauses, plain modern style) using the closest entry as a
  model, and say in the final message that it was drafted rather than taken from the
  library.

## Working with the other skills

- `legal-document-drafting` owns document structure and the build/lint/save flow; call
  this library from step (d) of that skill when composing the boilerplate and
  risk-allocation sections.
- `contract-review` uses these clauses as the "market position" baseline when reviewing
  a counterparty's draft and as replacement language when redlining.
