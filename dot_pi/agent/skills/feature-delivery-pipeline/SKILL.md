---
name: feature-delivery-pipeline
description: Generalized autonomous feature-delivery process for component-agnostic implementation, verification, review, rework, and delivery evidence
---

# Feature Delivery Pipeline

Use this skill for non-trivial feature work across any component, language, or repository. Keep the process proportional: small changes can compress stages, but do not skip contract, verification, and review evidence.

## 1. Contract

Restate the task before editing:
- Desired behavior and acceptance criteria.
- Explicit non-goals and constraints, including compatibility, migration, rollback, or deployment limits.
- Affected users, APIs, data, trust boundaries, and source-of-truth owners when known.
- Unknowns that must be resolved before naming a design or root cause.

If the contract is ambiguous, gather one discriminating fact before designing. Do not expand scope without evidence.

## 2. Scout and Context Pack

Build a reusable Context Pack before implementation. Prefer CodeGraph, repo-map, symbol graph, or call graph tools when available; otherwise use targeted file and text search. Localize hierarchically:
1. Identify the smallest relevant subtree or package.
2. Map entry points, callers/callees, data flow, owners, configuration, and tests.
3. Read only the relevant ranges, then widen if evidence requires it.
4. Deliberately exclude unrelated areas and record why.

The Context Pack should include:
- Contract restatement.
- Relevant files, symbols, and runtime/config paths.
- Owners/source of truth and existing patterns/APIs to preserve.
- Tests, fixtures, commands, and deterministic verification options.
- Risks, edge cases, concurrency/lifecycle/state concerns, and trust boundaries.
- Evidence with paths/line ranges, plus gaps.

## 3. Design and Plan

Choose the simplest viable fix that satisfies the contract:
- Name at least one alternative for non-trivial work and why it was rejected.
- Prefer existing owners, schemas, identities, lifecycle hooks, and validation boundaries over new machinery.
- Avoid duplicate caches, polling, reconciliation loops, background work, broad helpers, or new APIs unless the existing source of truth cannot meet the contract.
- Identify compatibility, migration, rollback, observability, and failure-mode implications.
- Define the verification plan before editing, including reproduction/regression tests when feasible.

## 4. Bounded Implementation

Implement in small, reviewable stages:
- Keep diffs scoped to the contract and preserve unrelated local changes.
- Add or update tests near the behavior boundary; prefer integration/regression coverage when behavior crosses modules.
- Keep edits component-agnostic unless the contract is component-specific.
- If a stage exceeds roughly 800 changed lines or 500 complex lines, split the stage or stop for design review.
- Call out breaking changes with an explicit migration note.

## 5. Deterministic Verification

Verify before declaring completion:
- Run the narrowest deterministic checks first: format/lint, type checks, unit/integration tests, schema/render checks, or dry runs.
- Reproduce the original failure when practical, then run the regression that proves it fixed.
- Record exact commands, paths, and outcomes. If a check is infeasible, say why and name the next best check.
- Do not refactor further until the current behavior is working.

## 6. Fresh-Context Human-Style Review

Review as if a maintainer is seeing the diff for the first time. Check:
- Contract and requirement coverage.
- Owner/source-of-truth alignment.
- Trust boundaries, validation boundaries, and secret handling.
- Lifecycle/state ownership, concurrency, retries, and error handling.
- Public API compatibility, migration and rollback needs.
- Observability, tests, and deterministic verification evidence.
- Unnecessary complexity or redundant helper layers.

Classify findings as blocking or suggestions. Avoid nitpicks unless they hide a concrete correctness, security, maintenance, or acceptance risk.

## 7. Bounded Rework or Design Reset

For blocking findings:
- Fix only the accepted issue, then rerun the relevant verification.
- Keep a short ledger: finding, classification, required change, validation, status.
- After two expanding rework cycles, stop patch accretion and reopen the design. Prefer deletion or a simpler owner/source-of-truth model before adding defensive layers.

If a review miss is discovered after delivery, write a brief review-miss retro: missed signal, why the process missed it, and one durable workflow correction.

## 8. Final Delivery Evidence

Before handoff, report:
- Files changed and why.
- Verification commands and results.
- Review outcome and remaining risks or infeasible checks.
- Compatibility, migration, rollback, or operational notes when relevant.
- Confidence level and any follow-up recommendations.
