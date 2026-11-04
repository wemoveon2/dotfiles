---
name: simplest-viable-fix
description: Proactively perform adversarial design review of the current MR, diff, branch, or design in review/rework contexts; attack assumptions, research simpler codebase alternatives, and choose the simplest viable architecture before implementing complexity-prone fixes.
---

# Simplest Viable Fix

Use this skill when a review comment, manager/maintainer feedback, reverted MR, audit finding, security/privacy request, fragile state-flow bug, or current MR/diff/design tempts you to add machinery. The goal is not to harden added complexity; the goal is to pull apart the current design, research simpler alternatives, and find the smallest architecture that satisfies the real contract.

Do not use this for trivial mechanical edits where ownership, trust boundary, and lifecycle are obvious.

## Invocation rule

When invoked, do **not** merely acknowledge the request or ask for a review comment. Infer the target from the prompt, current branch, MR URL/IID, current diff, ticket, or repository state whenever possible. Only ask the user to identify the target if no reviewable target can be found after a bounded check.

If the user asks to **review**, do not edit files unless explicitly asked. If the user asks to **fix** or implement rework, first produce the simplest viable fix note, then implement the chosen minimal diff.

## Autonomous adversarial review workflow

1. **Identify the target.** Determine the MR URL/IID, current branch, diff, design document, ticket, reverted MR, or review thread from the prompt or repo state.
2. **Gather evidence.** Inspect the current diff, existing review comments, CI status, relevant code owners and nearby patterns, authoritative docs, and tests that define the contract.
3. **Attack the design.** Challenge assumptions, ownership, trust boundaries, state lifecycle, concurrency behavior, failure modes, hidden consumers, migration risks, and signs of over-engineering.
4. **Research simpler alternatives.** Look in the existing codebase for ownership, identity, schema validation, lifecycle hooks, reconciliation behavior, cache semantics, or prior art before proposing fixes.
5. **Compare alternatives.** Weigh deletion, moving logic to the owner, reusing existing identity/schema/lifecycle, narrowing the API surface, or accepting pass-through behavior against adding new mechanisms.
6. **Choose the simplest viable design.** Select the smallest architecture that satisfies the real contract and avoids unnecessary moving parts.
7. **Produce actionable findings.** Rank blocking and non-blocking issues, then provide a minimal implementation and validation plan.

Keep evidence gathering bounded for small tasks: do not auto-load broad history, unrelated subsystems, or every review thread when the target and contract are already clear.

## Required premise challenge

Before editing or recommending rework, stop and challenge the requested fix:

1. **State the actual requirement.** Separate the reviewer wording from the product/API/runtime contract that must hold.
2. **Identify the owner.** Name the owner of the state or data, the authoritative source of truth, identity/schema/lifecycle, and who is allowed to mutate it.
3. **Draw the trust boundary.** Decide whether incoming data is trusted, untrusted, validated elsewhere, or only passed through.
4. **Find existing mechanisms.** Look for existing identity, schema validation, lifecycle hooks, reconciliation behavior, cache semantics, or ownership boundaries before adding new ones.
5. **Prefer smaller design moves.** Prefer deletion, moving logic to the owner, reusing identity/schema/lifecycle semantics, or narrowing the diff over adding guards around the wrong design.

## Complexity pause list

During proactive review, treat these as design smells until justified by evidence. Pause and write an explicit justification before adding or endorsing any of these:

- sanitizer or denylist logic
- background work, reconciliation loops, or polling
- listeners, callbacks, watchers, or observer chains
- custom caches or invalidation
- mutable shared side data
- source generation or generated mirrors
- cross-component state synchronization
- duplicate boundary validation outside the owning boundary
- per-consumer invalidation paths

Automated-review hardening suggestions are hypotheses, not requirements. Validate the threat model first: attacker, trusted/untrusted input, existing validation, impact, and why the proposed defense belongs at this layer.

## Review-mode output contract

When reviewing an MR, branch, diff, or design, produce:

```text
Simplest viable design review:
- Target and contract: <MR/diff/design/ticket and actual contract being evaluated>
- Current design summary: <what the current approach does and where ownership/state lives>
- Adversarial findings: <ranked blocking and non-blocking findings with evidence>
- Simpler alternatives considered: <codebase patterns or smaller designs researched>
- Recommended simplest design: <chosen architecture and why it is smallest sufficient>
- Minimal diff plan: <ordered changes, preferably deletion/move/reuse before new machinery>
- Validation plan: <tests/checks/manual proof tied to the contract>
- Open questions: <only questions that genuinely block a correct recommendation>
```

## Simplest viable fix note

Produce this short note before edits:

```text
Simplest viable fix note:
- Requirement: <actual contract to satisfy>
- Owner: <state/data owner and lifecycle authority>
- Existing mechanism: <identity/schema/lifecycle/cache/trust mechanism already present>
- Chosen minimal diff: <smallest change that satisfies the contract>
- Rejected alternatives / non-goals: <complexity not being added and why>
- Validation plan: <tests/checks/manual proof>
```

If there have already been two review iterations, the MR was reverted, a reviewer, maintainer, manager, or domain reviewer says to simplify, or the current branch shows accumulating defensive layers, re-open the design instead of locally patching symptoms.


## Maintainer feedback trigger

If a maintainer, manager, reviewer, or domain reviewer questions complexity or asks for simplification, treat it as a design-reset trigger: pause implementation, write the simplest viable fix note, and recommend early human design feedback if the simplest plan is still complex. Keep this lightweight for trivial mechanical changes.

## Biases to apply

- Delete accidental abstractions before reinforcing them.
- Use existing identity instead of mutable side data when identity is the real source of truth.
- Use schema/envelope validation and pass-through behavior when a boundary already defines trusted fields.
- Keep state changes at the owner; avoid syncing derived state across components.
- Make the diff easy to review: one contract, one owner, one validation path.
- Treat “more robust” as suspect unless it names the actual failure mode and boundary.
- Prefer a smaller architecture discovered in the codebase over bespoke background work, helper abstractions, watchers, caches, or sanitizers added for this MR.

## Generic failure patterns

### Parallel derived state

Bad direction: store lifecycle-derived facts as mutable side data and add per-consumer invalidation to keep every reader synchronized.

Simplest viable direction: make the value follow the owning identity and lifecycle semantics. The owner should expose the current source-of-truth state; consumers should not maintain parallel mutable state or custom invalidation paths.

Proactive review angle: inspect the current diff for parallel state, hidden consumers, and lifecycle mismatches before accepting a review comment that asks for more invalidation.

### Boundary hardening at the wrong layer

Bad direction: add arbitrary sanitizer or denylist hardening for fields already inside a validated trusted envelope.

Simplest viable direction: validate at the trust boundary and pass through schema-defined data. Only add local sanitization if the threat model shows untrusted input reaches this layer and the schema cannot express the constraint.

Proactive review angle: research existing boundary validation and schema contracts before adding denylist logic because an automated review flagged a generic hardening concern.

## Final check before editing

If the planned change adds a new moving part, ask: “Can this be deleted, moved to the owner, represented by existing identity/schema/lifecycle, or proven unnecessary by the trust boundary?” If yes, choose that instead.
