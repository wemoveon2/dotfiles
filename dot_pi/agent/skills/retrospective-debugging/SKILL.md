---
name: retrospective-debugging
description: Structured self-debugging workflow for agent failures — capture, diagnose, recover, and report. Triggers when an agent run fails repeatedly, loops without progress, or drifts from the intended task.
---

# Retrospective Debugging

Use this skill when an agent run is failing repeatedly, consuming tokens without progress, looping on the same tools, or drifting from the intended task.

## When to Activate

- Repeated tool calls or retries with no forward progress
- Context growth or prompt drift degrading output quality
- File-system or environment state mismatch between expectation and reality
- Tool failures that are likely recoverable with diagnosis
- PR has gone through 3+ direction changes without converging
- Building complex migration/compatibility logic for a change that hasn't been validated

## Four-Phase Loop

### Phase 1: Failure Capture

Before retrying, record the failure precisely.

```markdown
## Failure Capture
- Session / task:
- Goal in progress:
- Error:
- Last successful step:
- Last failed tool / command:
- Repeated pattern seen:
- Environment assumptions to verify:
```

### Phase 2: Root-Cause Diagnosis

Match the failure to a known pattern before changing anything.

| Pattern | Likely Cause | Check |
|---------|-------------|-------|
| Same command repeated N times | loop with no exit condition | inspect last N tool calls for repetition |
| Context overflow / degraded reasoning | unbounded notes, repeated plans, oversized logs | inspect recent context for duplication |
| `ECONNREFUSED` / timeout | service down or wrong port | verify service health, URL, port |
| `429` / quota exhaustion | retry storm or missing backoff | count repeated calls, inspect spacing |
| File missing after write / stale diff | wrong cwd, branch drift, race | re-check path, cwd, `git status`, file existence |
| Tests still failing after "fix" | wrong hypothesis | isolate exact failing test, re-derive the bug |
| Pre-commit hook failure loop | unstaged generated files or lint errors | check `git diff`, run linter on changed files |
| E2E test flake vs real failure | non-deterministic environment state | check if failure reproduces on retry, inspect k8s pod state |
| Solving a symptom, not the cause | jumped to fix without full diagnosis | Restate: "What is the user's actual problem?" before writing code |
| PR scope creep across sessions | each review comment adds new work | Check: does this change fix the original issue? If not, file it separately |
| Position flip-flopping on reviews | agreeing with each voice without defending analysis | Before changing direction, write one sentence defending current approach |
| Building before verifying assumptions | complex solution on unverified premise | Verify the assumption FIRST (read source code, run test), build SECOND |

Diagnosis questions:
- Logic failure, state failure, environment failure, or policy failure?
- Did the agent lose the real objective and start optimizing the wrong subtask?
- Is the failure deterministic or transient?
- What is the smallest reversible action that validates the diagnosis?

### Phase 3: Contained Recovery

Recover with the smallest action that changes the diagnosis surface.

Safe recovery actions:
- Stop repeated retries and restate the hypothesis
- Trim low-signal context — keep only active goal, blockers, and evidence
- Re-check actual filesystem / branch / process state
- Narrow scope to one failing command, one file, or one test
- Switch from speculative reasoning to direct observation (read the file, run the command)
- Escalate to human when the failure is high-risk or externally blocked

```markdown
## Recovery Action
- Diagnosis chosen:
- Smallest action taken:
- Why this is safe:
- What evidence would prove the fix worked:
```

### Phase 4: Introspection Report

End with a report that makes the recovery legible to the next agent or human.

```markdown
## Agent Self-Debug Report
- Session / task:
- Failure:
- Root cause:
- Recovery action:
- Result: success | partial | blocked
- Token / time burn estimate:
- Follow-up needed:
- Preventive change to encode later:
```

## Recovery Heuristics

Prefer these interventions in order:

1. Restate the real objective in one sentence.
2. Verify world state instead of trusting memory (read files, check git status).
3. Shrink the failing scope.
4. Run one discriminating check.
5. Only then retry.

**Bad:** retrying the same action three times with slightly different wording.
**Good:** capture failure → classify pattern → run one direct check → change plan only if the check supports it.

## Output Standard

When this skill is active, never end with just "I fixed it."

Always provide:
- The failure pattern
- The root-cause hypothesis
- The recovery action taken
- Evidence that the situation is now better or still blocked
