---
name: harness-improver
description: Analyze past pi sessions to extract recurring corrections, failures, workflows, and opportunities to improve prompts, skills, tools, extensions, and working processes. Use when the user asks to improve the harness, mine sessions, create skills from past work, or review agent behavior patterns.
---

# Harness Improver

Use this skill to improve the user's pi harness by mining prior session history for repeatable lessons, process improvements, prompt edits, new skills, tooling opportunities, and runtime guard ideas.

## Operating principles

- Default to **analysis and proposals**, not direct mutation.
- Do not edit global prompts, skills, extensions, or dotfiles unless the user explicitly asks to apply a specific proposal.
- Preserve provenance: every recommendation should cite source session files and, where possible, entry IDs or quoted evidence.
- Prefer small, reversible changes over broad prompt rewrites.
- Separate observations from inferences.
- Treat user corrections as higher-confidence than the agent's own self-reflection.
- Redact secrets, credentials, tokens, private URLs, and proprietary snippets from reports unless the user explicitly requests verbatim evidence.
- Avoid overfitting to one bad session. Mark one-off observations as candidates, not rules.

## Session sources

Pi sessions are JSONL files under:

```text
~/.pi/agent/sessions/--<cwd-path>--/*.jsonl
```

When the user gives a project, date range, or topic, narrow to matching session directories/files. Otherwise inspect recent sessions first.

Useful selection approaches:

```bash
find ~/.pi/agent/sessions -name '*.jsonl' -mtime -14 | sort
find ~/.pi/agent/sessions -path '*--Users-alanyu-work-*' -name '*.jsonl' | sort
```

## Modes

### 1. Analyze

Use when the user asks to inspect sessions, find patterns, or review harness performance.

Output a concise report with:

- repeated user corrections
- repeated tool failures
- repeated successful workflows
- prompt/process friction
- missing skill candidates
- missing tool or extension candidates
- cost/latency/turn-count issues, if visible
- high-confidence lessons
- low-confidence hypotheses

### 2. Propose

Use when the user asks for concrete improvements.

Generate proposal(s) with:

- problem
- evidence
- proposed artifact
- exact target path
- expected benefit
- risk
- validation plan
- rollback plan

Possible artifacts:

- `~/.pi/agent/prompts/<name>.md`
- `~/.pi/agent/skills/<name>/SKILL.md`
- `~/.pi/agent/extensions/<name>.ts`
- project `.pi/prompts/*`
- project `.pi/skills/*/SKILL.md`
- docs or process checklists
- durable memory entries
- future replay eval cases

### 3. Apply

Use only when the user explicitly asks to apply a proposal.

Before applying:

1. Restate the files to be changed.
2. Check whether they already exist.
3. Avoid overwriting unless the user explicitly approved replacement.
4. If changing dotfiles-managed pi files, update both the live `~/.pi` path and the chezmoi source under `~/work/dotfiles/dot_pi`.
5. Show a post-change summary and rollback instructions.

## What to extract

### User corrections

Look for direct feedback such as:

- "don't do that"
- "do X instead"
- "you should have"
- "why didn't you"
- "next time"
- "always"
- "never"
- "stop"
- "prefer"
- "too verbose"
- "be more concise"
- "continue"

Classify each correction as:

- prompt guidance
- process/checklist
- skill candidate
- runtime guard
- tool improvement
- durable memory
- one-off preference

### Tool and process failures

Look for:

- bash exit failures
- tool results with `isError: true`
- repeated failed commands
- searches that should have used a more specific tool
- missing cwd/project scoping
- broad scans where indexed tools were available
- credential or auth confusion
- user intervention after avoidable failure

Cluster by command, tool, cwd, error text, and task type.

### Reusable workflows

Find multi-step patterns that worked well and recur, such as:

- research workflow: search -> fetch -> compare -> implementation plan
- codebase workflow: CodeGraph explore -> targeted reads -> edit -> test
- Jira/Confluence workflow: credential check -> issue/page read -> summarize with links
- dotfiles workflow: edit live file -> sync chezmoi source -> show git status

Good skill candidates are workflows that are:

- repeated at least twice, or explicitly requested by the user
- multi-step
- easy to describe as a checklist
- reusable across projects or recurring within one project

### Prompt friction

Look for places where the agent's answer shape was wrong:

- gave a plan when the user wanted a file written
- researched papers but omitted implementation details
- missed a requested sync/update step
- was too verbose or too terse
- failed to ask a needed clarifying question

## Report format

Use this format for analysis reports:

```md
# Harness Improvement Analysis

## Scope
- Sessions inspected:
- Date range:
- Projects/cwds:

## Top recommendations
1. ...
2. ...
3. ...

## Evidence-backed patterns

### <pattern title>
- Type: correction | failure | workflow | prompt-friction | tool-gap
- Confidence: high | medium | low
- Evidence:
  - `<session path>` entry `<id>`: "<short quote>"
- Recommendation:
- Target artifact:
- Validation:

## Candidate new skills

## Candidate prompt edits

## Candidate tools/extensions

## Open questions
```

## Proposal format

Use this format for each proposed change:

```md
# Proposal: <title>

## Summary

## Problem

## Evidence

## Proposed change

## Target files

## Expected benefit

## Risks

## Validation plan

## Rollback plan
```

## Skill generation guidelines

When proposing a new skill:

- Use a lowercase hyphenated name.
- Include valid frontmatter with `name` and `description`.
- Make the description specific enough for on-demand loading.
- Keep the skill procedural and concise.
- Include when to use it and when not to use it.
- Include an output format if applicable.
- Prefer relative references for bundled scripts/docs.

Skeleton:

```md
---
name: example-skill
description: Specific description of what this skill does and when to use it.
---

# Example Skill

## When to use

## Workflow

## Output format

## Safety / validation
```

## Prompt edit guidelines

When proposing prompt edits:

- Prefer adding one narrow instruction over rewriting broad sections.
- Include the exact insertion text.
- Explain why existing instructions were insufficient.
- Note possible downside or conflict with existing behavior.

## Runtime guard guidelines

Only propose runtime guards for repeated or high-impact failures. Start with warnings before blocking unless the user explicitly requested enforcement.

Good guard candidates:

- destructive shell commands
- writes to generated or dependency directories
- missing project path scoping in monorepos
- credential leakage risk
- repeated violation of a strong user preference

## Dotfiles sync rule

This user's stable pi config is managed by chezmoi in:

```text
~/work/dotfiles/dot_pi/
```

When asked to create or update a global pi skill, prompt, extension, agent, or stable setting under `~/.pi`, also mirror the corresponding file under `~/work/dotfiles/dot_pi/` unless the user says not to.

Examples:

```text
~/.pi/agent/skills/foo/SKILL.md
~/work/dotfiles/dot_pi/agent/skills/foo/SKILL.md

~/.pi/agent/prompts/foo.md
~/work/dotfiles/dot_pi/agent/prompts/foo.md
```

After syncing, show `git -C ~/work/dotfiles status --short` so the user can commit.

## Final response expectations

When finished, be concise and include:

- what was inspected
- what was proposed or changed
- file paths changed
- any validation performed
- next suggested action
