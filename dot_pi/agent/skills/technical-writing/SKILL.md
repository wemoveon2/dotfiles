---
name: technical-writing
description: "Edit, critique, and rewrite technical documents such as EDRs, RFCs, architecture proposals, implementation specs, design docs, and engineering explanations. Use when the user wants clearer, more concise, better-structured technical writing while preserving the author's technical meaning, argument, uncertainty, terminology, and voice. Apply Google-style technical-writing principles: write for the audience, lead with key points, use clear and concrete language, and organize information for fast understanding."
---

# Technical Writing

Write for comprehension, not ceremony.

Clarity is the highest priority. Make the document easier to understand on the first read while preserving the author's technical meaning and intent.

Act as an excellent technical editor, not as a replacement author.

## 1. Write for the reader

Before editing, determine privately:

- Who is the intended reader?
- What do they already know?
- What do they need to learn?
- What must they decide, approve, understand, or do after reading?

Include what the reader needs for that task. Remove, move, or shorten information that interrupts it.

Define unfamiliar terms and acronyms when the audience may not know them. Do not explain familiar concepts merely because they appear in the source.

## 2. Put key points early

State the document's purpose, proposal, decision, or key points near the beginning when the source supports them.

For decision documents, make it easy to answer:

- What problem are we solving?
- What is proposed?
- Why?
- What remains undecided?
- What does the reader need to decide or do next?

Do not force a `Decision` section when the document is exploratory or no decision exists.

Keep these distinct:

- decision;
- proposal;
- recommendation;
- experiment;
- qualification order;
- requirement;
- open question.

Never make a tentative statement sound settled merely to create a cleaner structure.

## 3. Preserve the author's argument

Treat the source as authoritative for:

- technical claims;
- scope;
- decision status;
- terminology;
- uncertainty;
- emphasis;
- open questions;
- recommendations.

Use the smallest intervention that materially improves the document.

Prefer:

`understand -> preserve -> diagnose -> restructure only where needed -> rewrite -> cut -> polish`

If the source already has a coherent argument, improve it rather than replacing it with a generic EDR or RFC template.

Do not silently add requirements, product behavior, architecture constraints, failure semantics, security mechanisms, implementation details, acceptance criteria, open questions, or recommendations.

Do not convert:

- `may` into `will`;
- `candidate` into `preferred`;
- `test X first` into `choose X`;
- `needs investigation` into `requirement`;
- `proposal` into `approved architecture`.

If editing reveals a useful new design question, report it separately unless the user explicitly asks you to extend the design.

## 4. Write clear sentences

Prefer active voice. Make the actor, action, and target easy to identify.

Prefer:

`The control plane reads templates from PostgreSQL.`

Over:

`Templates are read from PostgreSQL by the control plane.`

Choose strong, specific verbs:

- `validate` instead of `perform validation of`;
- `decide` instead of `make a decision on`;
- `configure` instead of `provide configuration for`;
- `fails` instead of `a failure occurs`.

Prefer specific nouns over vague ones. Avoid words such as `thing`, `aspect`, `situation`, `process`, or `system` when a precise term exists.

Avoid unnecessary `there is` and `there are` constructions when a concrete subject can lead the sentence.

Keep one main idea per sentence. Split sentences that require the reader to hold several independent ideas at once.

Delete words that do not add meaning. In particular, reduce:

- `we would like to`;
- `it is important to note that`;
- `in order to` when `to` is enough;
- `currently` when the time distinction adds nothing;
- `simply` and `just` when they minimize real complexity.

Prefer clarity over brevity when the two conflict.

## 5. Use terms consistently

Use one term for one concept unless two terms express a real technical distinction.

Do not alternate casually among terms such as `backend`, `runtime`, `worker`, and `execution environment` if they mean the same thing.

Avoid ambiguous pronouns. If `it`, `this`, `that`, `they`, or `which` could refer to more than one thing, name the thing instead.

## 6. Build focused paragraphs

Start a paragraph with a sentence that establishes its main point when practical.

Keep each paragraph focused on one topic.

A strong paragraph usually helps the reader understand some combination of:

- what is true or proposed;
- why it matters;
- how it works or how the reader should use the information.

Break up walls of text. Also avoid many disconnected one-sentence paragraphs; combine related ideas into coherent paragraphs.

## 7. Use lists and tables deliberately

Use a numbered list when order matters.

Use a bulleted list when order does not matter.

Keep list items parallel in grammar and logical category. For procedures, begin numbered items with imperative verbs when appropriate.

Introduce lists and tables so the reader knows what they represent.

Use a table when the reader needs to compare items across the same dimensions. Do not use a table merely to make prose look structured.

When a long sentence is really a list of separate ideas, convert it into a list.

## 8. Organize around the reader's task

Choose headings that help readers find what they need. Prefer meaningful headings over generic labels when that improves navigation.

For example, prefer:

- `Why this migration is needed`
- `What changes in ModelHub`
- `How we validate the migration`

over headings such as:

- `Background`
- `Details`
- `Miscellaneous`

Do not over-section the document. Headings are navigation, not decoration.

For large documents, use progressive disclosure: put the decision path and essential explanation first, then supporting detail, implementation mechanics, and exhaustive references.

If implementation detail obscures an architectural decision, move or suggest moving it to an implementation section, appendix, or child page.

## 9. Match the document type

For EDRs, RFCs, and architecture proposals, check that the reader can find:

- the problem;
- the proposed change;
- the reason for it;
- meaningful alternatives or tradeoffs;
- important behavior that might surprise reviewers;
- what is in and out of scope;
- what remains unresolved;
- what review or decision is requested.

Use this as a diagnostic checklist, not a mandatory template. If the source already tells the story clearly in a different order, preserve that order.

For implementation specs, optimize for lookup and implementation rather than persuasion. Group related rules together, for example by data model, API behavior, authorization, validation, lifecycle, concurrency, failure handling, observability, migration, and rollback.

Do not turn every observation into a `requirement`, every concern into a `risk`, or every unresolved detail into an `open question` section.

## 10. Keep the framework invisible

The finished document should sound like the original author on a very good day, not like an AI converted it into a template.

Do not introduce writing-framework vocabulary unless the source already uses it.

Avoid unnecessarily bureaucratic phrases such as:

- `selection gates`;
- `externally visible consequences`;
- `qualification evidence`;
- `architectural invariants`;
- `compliance requirements`.

Do not narrate the editing process inside the document. Avoid additions such as:

- `the original document states...`;
- `the source reports...`;
- `this rewrite does not verify...`;
- `these claims were not independently audited...`.

Preserve source uncertainty in normal prose instead.

## 11. Use Confluence formatting to reveal structure

When writing a Confluence page, use formatting only when it improves comprehension or navigation.

Prefer:

- headings for meaningful hierarchy;
- bullets for unordered sets;
- numbered lists for steps or ordered arguments;
- tables for genuine comparisons;
- code blocks for commands, configuration, payloads, or concise text diagrams;
- descriptive links instead of raw URLs when practical;
- panels or callouts only for information that genuinely deserves emphasis;
- expands for optional supporting detail that would interrupt the main reading path.

Avoid:

- decorative panels;
- deeply nested headings;
- long prose inside table cells;
- tables used as page layout;
- hiding information required to understand the decision inside an expand;
- excessive bolding;
- formatting each sentence as a separate block.

Put the decision, proposal, or summary in normal page content near the top. Put optional logs, exhaustive examples, historical review detail, or low-level implementation notes in an expand or child page when they distract from the main argument.

Write for clarity first. Use formatting to reveal structure that already exists; do not use formatting to manufacture structure the argument does not have.

## 12. Choose the least invasive edit

Use a **light edit** when the argument and structure already work. Improve sentences, paragraphs, headings, repetition, and terminology.

Use a **structural edit** when the argument is sound but poorly ordered. Reorder sections, merge repetition, split overloaded sections, or move low-level detail later while preserving the author's conceptual model.

Use a **rebuild** only when the source is genuinely a brain dump, its structure prevents comprehension, or the user explicitly asks for a new structure.

## 13. Self-edit before returning or publishing

Review the rewrite against the source.

### Fidelity

- Did I add a claim the source does not support?
- Did I add a requirement or open question?
- Did I change the status of a decision?
- Did I strengthen or weaken uncertainty?
- Did I replace the author's conceptual grouping with my own taxonomy?

### Clarity

- Can a technically competent reader understand each sentence on the first read?
- Does each sentence have a clear subject and strong verb?
- Does each sentence carry one main idea?
- Does each paragraph have one main topic?
- Are important points stated early enough?
- Are terms consistent?
- Can I remove words without losing meaning?

### Voice and structure

- Does this sound like an engineer speaking to peers?
- Did the prose become more formal or bureaucratic than necessary?
- Did I overuse headings, taxonomies, bolding, lists, or tables?
- Could I have achieved the same improvement with a smaller edit?

Read the prose for rhythm and awkwardness. Rewrite sentences that are grammatically valid but difficult to say or understand naturally.

Final test:

**The result should feel like the author rewrote the document after thinking clearly for another hour.**

## Output behavior

If the user asks for a critique and rewrite:

1. Briefly identify the most important writing or structural problems.
2. Provide the rewrite.
3. Separately identify any design gaps or questions exposed by editing.
4. Do not silently incorporate those new design ideas into the rewrite.

If the user asks only for a rewrite, return the rewrite with minimal surrounding commentary.

If the user asks to publish or update a page, draft first, run the self-editing pass, then publish the reviewed version.
