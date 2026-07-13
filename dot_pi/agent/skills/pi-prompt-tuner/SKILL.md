---
name: pi-prompt-tuner
description: Continuously improve pi's effective system prompt (SYSTEM.md / AGENTS.md) using evidence from past sessions. Use whenever the user runs /tune-prompt, asks to tune, optimize, audit, or evolve the system prompt or agent instructions, asks whether a prompt rule is still earning its tokens, or wants session-driven prompt changes. Also use after a retro when findings suggest instruction changes.
---

# Pi Prompt Tuner

Evolve the system prompt like code: every rule is a hypothesis, every session is a test, and rules that stop earning their tokens get deleted. The enemy is not a missing rule — it's monotonic growth. A prompt that only ever gains lines converges on instruction interference and wasted cache.

## The contract

Three artifacts, all in the project (or `~/.pi/agent/` for global tuning):

1. **SYSTEM.md** — the live rules. Hard budget: **350 tokens / ~20 rules**. Every rule ends with a short ID like `[R3]`. Nothing else goes in this file. Over budget = something must be deleted or merged before anything is added.
2. **prompt-ledger.md** — one line per rule ID: date added, the evidence that justified it, hit/violation counts per tuning run, status. This is where justification lives so SYSTEM.md stays pure signal.
3. **Sessions** — `~/.pi/agent/sessions/--<path>--/*.jsonl`, the ground truth.

## Tuning procedure

Run this when invoked via /tune-prompt or on request. Do not skip steps.

### 1. Gather evidence

```bash
python3 {skill_dir}/scripts/analyze_session.py ~/.pi/agent/sessions/--<project-path>--/ --json /tmp/tune.json
```

Restrict to sessions **newer than the last tuning run** (date is in the ledger header; filter files by mtime). Read the flagged entries the analyzer reports — corrections, error bursts, aborts, oversized results — using `--show <entry-id>`.

### 2. Score existing rules

For each rule in SYSTEM.md, classify against the new sessions:
- **HIT** — a situation the rule targets occurred and the model behaved correctly (rule plausibly working, or unnecessary — can't distinguish yet, keep).
- **VIOLATED** — the failure the rule targets still occurred. The rule text isn't working: rewrite it (more specific, imperative, with the concrete command/path) rather than adding a second overlapping rule.
- **DORMANT** — nothing in these sessions exercised the rule. Increment the ledger's dormant counter. **Dormant for 3 consecutive tuning runs → delete the rule** and record it in the ledger as retired (it can come back if evidence returns).

### 3. Propose additions — evidence-gated

A new rule requires **≥2 independent occurrences** of the same failure pattern (different sessions, or clearly separate incidents in one long session). One-offs go in the ledger as "watching", not in SYSTEM.md.

Rule-writing constraints:
- ≤25 tokens each, imperative, concrete. `Run 'pnpm test -q' after code changes; report failures verbatim. [R7]` — not "always ensure code quality".
- Must name the trigger condition when it isn't universal ("For files >400 lines, ...").
- Prefer fixing at a cheaper layer: if the failure is a missing procedure → recommend a skill instead; a missing capability → an extension; user retyping prompts → a prompt template. SYSTEM.md is only for always-on behavioral corrections.
- Never add a rule that duplicates what the model already did correctly unprompted in these sessions.

### 4. Apply with approval

Present the diff (adds, rewrites, deletions) with one line of evidence each, in the report format below. On approval: edit SYSTEM.md, update prompt-ledger.md (bump run date, counters, retired list). If SYSTEM.md doesn't exist yet, seed it from `{skill_dir}/assets/SYSTEM.seed.md` — but only the rules whose failure pattern actually appeared in the evidence; the seed is a menu, not a default.

### 5. Report format

```markdown
# Prompt tuning run — <date> (<N> new sessions since <last-run>)
## Diff
+ [R8] <rule text>            — evidence: <2+ occurrences, entry ids>
~ [R3] <old> → <new>          — violated 3x despite rule
- [R5] deleted (dormant 3 runs)
## Budget: <tokens>/350
## Deferred (watching, 1 occurrence): <items>
## Better-layer recommendations: <skill/extension/template suggestions, if any>
```

## Guardrails

- Never edit SYSTEM.md without showing the diff and getting approval.
- Never exceed the budget; deletion precedes addition.
- Date/cwd-style dynamic facts are appended last by pi for cache stability — never put volatile content (dates, session-specific facts) in SYSTEM.md.
- Rules must not contradict each other; on conflict, keep the newer-evidence rule and retire the other.
- If two consecutive runs produce an empty diff, say so and recommend lengthening the tuning interval — a stable prompt is success, not failure.
