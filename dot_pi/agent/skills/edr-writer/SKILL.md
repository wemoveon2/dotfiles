---
name: edr-writer
description: Draft, revise, simplify, or review Engineering Design Records (EDRs) and ADRs. Use for architecture proposals and decision documents that need a clear goal, reader context, precise contract, evidence, and concise wording.
---

# EDR Writer

Make the document serve one decision or contract. Readers should understand
why it exists, what it proposes, what is already decided, and what remains
open—without being walked through the writer's research.

Use this skill to draft, revise, or review an EDR/ADR, including a focused
brevity pass. Invoke explicitly with `/skill:edr-writer` if automatic loading
misses it. Apply it automatically when the request is to create or change a
design decision document. Match the effort to the task; a small edit does not
need a review committee.

## 1. Establish the brief before writing

Infer these from the request and current sources; do not make the user repeat
them. Keep the brief internal, or show at most four short lines when alignment
is useful:

- **Goal:** the one decision, rule, or behavior the document must establish,
  and the consequence of leaving it undecided.
- **Reader:** who must understand or approve it, what they already know, and
  the first question they need answered.
- **Authority:** what is ratified, implemented, proposed, disputed, or
  unverified; identify who can approve open decisions.
- **Boundary:** what this document does not decide. Keep downstream integration
  in a short boundary rather than creating a second design.

If the goal or an approval-critical choice is genuinely ambiguous, ask one
focused question. Otherwise make a bounded assumption explicit and continue.
When an edit is authorized, do not return only a plan.

## 2. Gather bounded, primary evidence

Start with the freshest document version. Follow only the decisions,
requirements, examples, and implementation or tests needed to support its
claims. Prefer primary sources and relevant sections over broad histories.

Treat chat, review comments, and draft proposals as context unless they record
an actual decision. For each material claim, privately note its status
(**settled / observed / proposed / open**), source, and decision owner.

Do not promote a draft PRD into a ratified decision. If sources do not support
a claim, qualify it, mark it open, or remove it. Do not invent API shapes,
field values, identifiers, hashes, sample artifacts, rollout status, or
sign-off.

Keep author-approved sections, examples, tables, and native links unless a
specific defect requires a change. Preserve necessary exact bytes and
technical detail; avoid rewriting approved material for style alone.

When relevant, distinguish:

- a computed value from an issued identifier;
- a digest string from verification of the underlying bytes;
- intended behavior from behavior implemented, deployed, or observed;
- an assumption from an explicitly approved decision.

## 3. Draft around the reader's question

Lead with the gap and proposed answer, not chronology or implementation
archaeology. Choose headings for this decision; do not impose a universal EDR
template. Put the contract in the body, covering what applies:

- inputs, outputs, and transformations;
- inclusions, exclusions, and edge cases;
- invariants, versioning, and compatibility;
- ownership, approval points, and observable outcomes.

If a set is open-ended, state the inclusion rule and explicit exceptions rather
than claiming an exhaustive list. Put owner decisions once in a compact
approval section. Keep operator-facing workflow ahead of internal mechanics
when that helps the reader act.

Use one small worked example only when it removes real ambiguity. Verify its
values against a source. Label excerpts as excerpts and hypothetical
interfaces as hypothetical. Do not restate one flow as prose, a table, and
multiple near-identical examples.

## 4. Check claims and cut needless text

Before delivery, challenge the draft:

1. Can the intended reader state the decision and its limits after the first
   screen?
2. Does every section change a decision or implementation? Delete or move
   background that does not.
3. Are normative rules precise enough to test? Check defaults, exclusions,
   compatibility, source of truth, and trust boundaries against code, schemas,
   or tests when making factual claims.
4. For claims spanning languages or systems, seek a direct discriminating
   check. Flag defaults or compatibility claims that need tests; do not call
   them proven by prose or a single fixture.
5. Are ratified, proposed, and missing pieces visibly distinct? Does any line
   imply a local calculation is authoritative, a digest verifies bytes, or an
   unfinished integration is live?
6. Is rationale repeated? Keep its strongest instance and delete duplicate
   explanations, while retaining necessary rules and technical tables.

Prefer short paragraphs and a compact main body. Roughly 600–1,000 words
outside essential tables and code is a prompt to edit, not a hard limit. Do not
remove a necessary contract just to hit a word count. If a reviewer calls the
draft verbose, remove repetition before removing an endorsed requirement.

For a consequential EDR, get one focused technical or product review when it
adds independent evidence. Classify findings as factual defect, unresolved
owner decision, or optional suggestion; the writer owns the final disposition.
Review proportionally—no mandatory heavy workflow for a trivial document.
Do not silently change an identity or version contract to satisfy style
feedback.

## 5. Revise and hand off safely

On revision, compare with the freshest source and preserve intervening author
edits. Show or change only the sections needed. Never overwrite newer work
from a stale local draft.

Do not publish, send for review, or write to a live page unless explicitly
asked. Do not make automatic Confluence, Slack, or other external writes. If
a live update is authorized, check the current version immediately before
writing, abort on conflict, then read back and verify the result. If the
service normalizes content, verify it semantically; do not blindly retry.

Deliver the document or changed path first. Then state the decision in one
sentence, meaningful changes, checks actually performed, and unresolved owner
questions. Do not include the internal brief, a long research log, or generic
self-congratulation in the EDR.
