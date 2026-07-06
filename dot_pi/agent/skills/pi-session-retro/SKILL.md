---
name: pi-session-retro
description: Retroactively analyze pi coding agent sessions (~/.pi/agent/sessions/*.jsonl) to find concrete improvements to the harness setup — AGENTS.md / SYSTEM.md instructions, skills, prompt templates, extensions, tool configuration, compaction settings, and model/thinking-level choices. Use this whenever the user wants to review, audit, debug, or learn from past pi sessions, asks "why did that session go badly", wants to reduce token cost or wasted turns, wants to know what skills or extensions they should build, or mentions analyzing agent transcripts/session logs for harness improvements — even if they don't say "retro" explicitly.
---

# Pi Session Retro

Analyze past pi sessions and turn what actually happened into specific, actionable changes to the user's harness setup. The output is a retro report: evidence-backed findings, each mapped to a concrete pi lever (AGENTS.md, skill, prompt template, extension, settings, or model choice).

The core idea: session JSONL files are ground truth about where the harness fought the user — failed tool calls, user corrections, context bloat, repeated boilerplate prompts, lossy compactions, abandoned branches. Quantitative signals locate the problems; reading the transcript around those signals explains them; the improvement taxonomy converts them into fixes.

## Workflow

### 1. Locate sessions

Sessions live at `~/.pi/agent/sessions/--<path>--/<timestamp>_<uuid>.jsonl`, where `<path>` is the project working directory with `/` replaced by `-`.

Ask (or infer from context) what scope the user wants: one specific session, a project directory, or everything. For "how is my setup doing overall", analyze the whole project directory. For "that session went off the rails", analyze the single file.

```bash
ls -lt ~/.pi/agent/sessions/                 # projects
ls -lt ~/.pi/agent/sessions/--*myproject*/   # sessions for a project, newest first
```

### 2. Run the quantitative pass

Run the bundled analyzer on the target file(s). It parses the session tree, computes metrics, and — critically — emits a list of **flagged entry IDs** worth reading manually.

```bash
python3 scripts/analyze_session.py <session.jsonl> [more.jsonl ...]   # human-readable report
python3 scripts/analyze_session.py <dir-or-files> --json out.json    # machine-readable
python3 scripts/analyze_session.py <session.jsonl> --show <entry-id> # print transcript around an entry
```

The report covers: token/cost totals and cache efficiency, tool-call counts and error rates per tool, error bursts (consecutive failures), user-correction heuristics, oversized tool results (context bloat), repeated bash commands (tool/skill candidates), repeated user-prompt prefixes (prompt-template candidates), compactions, branch/abandonment stats, model and thinking-level changes, and stop-reason anomalies (`error`, `aborted`, `length`).

Treat the numbers as pointers, not conclusions. A 20% bash error rate might be healthy exploratory iteration or might be the model flailing — only the transcript tells you which.

### 3. Read the flagged transcript sections

For each flagged region (error bursts, corrections, aborts, compactions), use `--show <entry-id>` or read the JSONL directly to answer: what was the model trying to do, why did it fail or get corrected, and would a harness change have prevented it? See `references/session-format.md` for the entry schema if you need to parse by hand.

Prioritize by cost: recurring patterns across sessions > expensive one-offs > single small annoyances. A correction that appears in one session is noise; the same correction in four sessions is a missing AGENTS.md rule.

### 4. Map findings to harness levers

Read `references/improvement-taxonomy.md` and use it to convert each confirmed finding into a specific change. Every recommendation names the lever (AGENTS.md, SYSTEM.md, skill, prompt template, extension, settings.json, model/thinking level) and includes the actual proposed content or config — not "consider adding instructions" but the instruction text itself, ready to paste.

### 5. Write the retro report

ALWAYS use this structure:

```markdown
# Pi Session Retro — <scope> (<N> sessions, <date range>)

## Summary
2-4 sentences: overall health, biggest cost driver, top recommendation.

## Metrics snapshot
Tokens, cost, cache-read ratio, tool error rates, corrections/session, compactions.

## Findings
### F1. <Short title> (severity: high/med/low, seen in X/N sessions)
- Evidence: entry IDs / quotes / counts
- Diagnosis: why this happened
- Recommendation: <lever> — exact content/config to add

## Quick wins vs. structural changes
One-line split of which recommendations are paste-and-go vs. require building.
```

Offer to implement the recommendations directly (write the AGENTS.md additions, scaffold the skill or extension). Pi extensions are TypeScript; skills are SKILL.md directories in `~/.pi/agent/skills/` or the project's `.pi/skills/`.

## Things to watch for

- **Branches are signal, not garbage.** An abandoned branch means the user rewound — read what happened just before the branch point; that's usually a failure the metrics missed.
- **Compaction is lossy.** If corrections cluster shortly after a `compaction` entry, the summary dropped something important — a compaction-tuning or extension recommendation, not a model complaint.
- **`excludeFromContext: true` bash entries** are user-run `!!` commands — exclude them from model-behavior stats (the analyzer already does).
- **Multiple models per session.** Attribute errors and cost to the model active at the time (the analyzer tracks `model_change` entries); don't blame the wrong model.
- **Privacy.** Session files contain real code, paths, and possibly secrets echoed in tool output. Quote minimally in reports and never suggest publishing sessions without flagging this.
