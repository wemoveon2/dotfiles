---
name: bounded-mr-rework
description: Address MR/PR review findings, bounded rework requests, or repeated audit loops without reopening accepted scope.
---

# Bounded MR Rework

Use this skill to turn review findings into a finite, evidence-backed implementation loop.

## Workflow

1. **Freeze baseline.** Record the starting diff, tests, user acceptance criteria, and known external blockers. Do not broaden scope.
2. **Build one acceptance ledger.** Classify every finding as `introduced defect`, `external blocker`, `pre-existing issue`, `assumption`, or `suggestion`. Record evidence, required change, validation, and status.
3. **Adjudicate contradictions before editing.** If an audit conflicts with an accepted decision, make one direct check of actual runtime/deployment semantics. The parent owns the canonical verdict; audit output is advisory.
4. **One-plan execution gate.** For already-authorized edits, allow one bounded plan maximum. The next action must produce a diff or one discriminating observation. Plan-only build output is a failure; a worker retry is allowed at most once, then the parent edits deterministically or checkpoints. Repeated worker retries are forbidden.
5. Implement only ledger-required changes. Keep external blockers external; do not “fix” them in the patch.
6. **Audit once per implementation batch.** Validate the complete batch against the ledger and acceptance criteria. Allow at most two total rework cycles, and require explicit user approval before starting another rework cycle. After approval to continue, narrow to the named blocker; do not reopen scope.
7. **Reset design when findings grow.** If each review cycle uncovers new classes of issues, or fixes accrete background work, reconciliation, polling, cross-component state sync, custom caches/invalidation, duplicate boundary validation, sanitizers, generated mirrors, or helper layers, stop patching symptoms. Freeze the ledger, write the simplest viable fix note, and reopen the design with the user or maintainers/domain reviewers.
8. Prefer minimum-sufficient evidence. Do not add provenance, verifier, or tooling unless acceptance criteria require it.
9. Commit locally only after accepted validation. Never push without immediate, explicit user approval.

## Exact acceptance-ledger schema

| ID | Finding | Classification | Evidence | Required change | Validation | Status |
|---|---|---|---|---|---|---|
| F-001 | Short finding | introduced defect / external blocker / pre-existing issue / assumption / suggestion | File, command, or runtime observation | Exact patch or `none` | Test/check and result | open / accepted / blocked / rejected |

Every row must have evidence and a status; external blockers require an owner or next observation.

## When not to use

- Do not use for initial broad investigation or exploratory architecture work.
- Do not use for urgent production triage; follow the incident/debugging fast path and prioritize one discriminating observation.

## Final output format

```text
Baseline: <frozen diff, criteria, and tests>
Verdict: <accepted | blocked | needs rework>
Acceptance ledger:
<table using the exact schema above>
Changes: <paths and concise change list>
Validation: <checks and results>
External blockers: <owner/next observation, or none>
Rollback: <git restore commands for only the changed paths>
```
