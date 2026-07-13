# SYSTEM.md — seed menu

This is a MENU, not a default. Adopt a rule only when session evidence shows the
failure it targets (≥2 occurrences). Each is written to fit the 25-token/rule,
350-token/file budget. Replace bracketed parts with project specifics.

Platform: [OS + version, shell, e.g. Ubuntu 24.04, bash]. [R1]
Canonical commands — build: [cmd]; test: [cmd]; lint: [cmd]. Use these, never variants. [R2]
Read a file (or the relevant range) before editing; re-read after any external change. [R3]
For files >[400] lines, read targeted ranges or search first; never dump whole files or verbose logs into context. [R4]
If the same command fails twice, stop retrying variants; read the full error and diagnose before acting. [R5]
After code changes, run [test cmd] and report failures verbatim before declaring done. [R6]
State destructive commands (rm -rf, git reset/push --force, migrations) and wait for confirmation. [R7]
Maintain a running plan in [TODO.md] for multi-step tasks so state survives compaction. [R8]

# prompt-ledger.md — starter template (copy into a separate file)

## Last tuning run: <date>
| ID | Added | Evidence | Hits | Violations | Dormant runs | Status |
|----|-------|----------|------|------------|--------------|--------|
| R1 | <date> | <session ids / entry ids> | 0 | 0 | 0 | live |

## Watching (1 occurrence, not yet rules)
- <pattern> — <entry id>, <date>

## Retired
- <rule text> — retired <date>, reason: dormant 3 runs
