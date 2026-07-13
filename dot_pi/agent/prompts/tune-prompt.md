---
description: Tune SYSTEM.md from session evidence (evidence-gated, budget-capped)
---

Run a prompt tuning pass using the pi-prompt-tuner skill.

Scope: sessions for this project newer than the last run recorded in prompt-ledger.md
(all sessions if no ledger exists yet).

Follow the skill's procedure exactly: gather evidence with the analyzer, score every
existing SYSTEM.md rule as HIT / VIOLATED / DORMANT, propose additions only for failure
patterns with at least 2 independent occurrences, and keep SYSTEM.md within its 350-token
budget — delete or merge before adding. Prefer recommending a skill, extension, or prompt
template over a new rule when the failure is procedural or a missing capability.

Show me the diff and the tuning report before touching any file. Do not apply changes
until I approve.
