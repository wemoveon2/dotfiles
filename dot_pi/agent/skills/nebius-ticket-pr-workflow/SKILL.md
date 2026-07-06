---
name: nebius-ticket-pr-workflow
description: Use for Nebius Jira/GitLab/Confluence ticket and PR work, especially AIBE/AI Studio changes. Guides MCP research, branch naming, work logs, phased commits, generated artifact review, validation, subagent review, MR handoff, and strict push approval.
---

# Nebius Ticket PR Workflow

Use this skill for Nebius ticket work that touches Jira, Confluence, GitLab merge requests, Slack context, AI Studio, Terraform/Helm/generated artifacts, or multi-step review/validation loops.

The goal is to make ticket work predictable: research from source systems, keep a concise log, make small reversible changes, validate generated artifacts, commit atomically, and never push without explicit current approval.

## Non-negotiables

- Do not run `git push` unless the user explicitly approves the push in the current turn.
- Keep commits atomic: one logical change per commit, stage only intended paths, inspect `git status` and `git diff --cached` first.
- Use the branch naming convention `user/alan-yu/AIBE-<number>-<short-slug>` when creating Nebius ticket branches unless the user gives another name.
- Do not mutate production, upload secrets, apply Terraform/OpenTofu, run deploy commands, or alter Helm ownership boundaries without explicit approval for that action.
- Redact secrets by default. For secret-value validation, prefer hashes, metadata, semantic JSON comparison, or restricted temp files with `0600` permissions.

## 1. Intake and source-of-truth discovery

1. Identify the ticket key, target repo, branch/MR, and requested outcome.
2. Read the Jira issue with the Atlassian/Jira MCP when available.
3. Read linked Confluence docs with the Confluence MCP; use targeted sections before full-page dumps.
4. Use Slack only as needed for context. Public search is fine; ask before searching private channels or DMs.
5. Inspect the repo state before changing anything:

```bash
git status --short --branch
git branch --show-current
git log --oneline -5
```

6. If creating a branch, use:

```text
user/alan-yu/AIBE-<number>-<short-slug>
```

## 2. Working log

For long-running ticket work, create or reuse a concise log:

```text
tmp/<ticket-key-lowercase-or-slug>/log.md
```

Log only action/result summaries, command names, artifact paths, hashes, and blockers. Do not paste helper docstrings, large command output, or secret values into the log.

Good log entry shape:

```md
## Step N — <short action>
- Command: `<sanitized command or script name>`
- Result: passed/failed + short reason
- Artifacts: `<paths>`
- Next: `<next action or blocker>`
```

## 3. Plan before implementing

Before code changes, write a short plan that separates:

- research and design confirmation
- code changes
- generated artifact changes
- validation
- review/subagent pass
- commits
- push/MR handoff

Ask focused questions when the ticket/design leaves a real ambiguity. Do not ask broad multi-part questions if a safe read-only investigation can answer it.

## 4. Implementation discipline

- Keep generated artifacts separate from generator/tooling changes when practical.
- If generated files change many unrelated lines, inspect why before accepting the diff.
- Prefer changing the generator over manually patching generated output, unless the user explicitly asks for a manual artifact-only edit.
- For README/user docs, start with the human workflow and command sequence, then put design rationale and edge cases later.
- For code reviews, validate each review point against the code before treating it as real.

## 5. Validation checklist

Choose the smallest validation set that proves the change:

- formatting/diff hygiene: `git diff --check`
- targeted unit tests or smoke tests
- CLI `--help` or dry-run when changing a CLI
- generated artifact render/diff checks when changing Helm/Terraform generators
- read-only environment checks before any mutating operation
- `git status --short --branch` after validation

When validating secrets or credentials, report paths, object IDs, hashes, readiness conditions, and semantic equality results. Do not paste raw secret values into chat by default.

## 6. Review loop

For high-risk Nebius PRs, dispatch independent reviewers with narrow roles, for example:

- design/security compliance
- correctness and edge cases
- docs/UX/generated artifact review

Give reviewers the Jira/Confluence context and relevant diffs. Ask for concise P0/P1/P2 findings only. After they return, independently verify each issue before changing code or reporting it as valid.

## 7. Commit and handoff

Before each commit:

```bash
git status --short --branch
git diff --stat
git diff --cached --name-only
```

Stage only intended files. After committing, report:

- commit hash
- files changed
- validation run
- remaining risks or follow-ups

Then stop. Ask for explicit confirmation before any push.
