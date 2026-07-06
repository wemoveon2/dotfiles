# Global Agent Instructions

## Git commits and pushes

- Commit changes atomically: keep each commit focused on one logical change, stage only the intended paths, and inspect `git status`/`git diff --cached` before committing.
- Do not run `git push` on your own. After any commit, stop, report the commit hash and what changed, and ask the user for explicit confirmation before pushing.
- Treat prior blanket permission as insufficient for pushes; require an explicit user confirmation immediately before each push.

## Timebox and checkpoint rule

- When work exceeds roughly 20 minutes, or after 2 related tool/process failures, stop and provide a concise checkpoint: current status, files changed, validations run, and remaining options.
- Ask before continuing unless the user explicitly requested exhaustive/autonomous completion.

## Context budget and tool output

- Prefer targeted reads: use line ranges, headings, section queries, symbol-specific tools, or concise searches before full-file/full-doc reads.
- Do not pull full fetched pages, full command logs, or broad trace/flow evidence into context unless the user explicitly asks.
- If a tool result is likely to exceed roughly 20k characters, save raw output to `/tmp` or a project log and read only the relevant excerpt.
- For trace/flow/subagent work, request concise findings and evidence IDs instead of full transcripts unless full evidence is needed.

## Documentation and logs

- User-facing READMEs should start with the human operator workflow before implementation details.
- Keep implementation rationale, one-off dry-run examples, and debugging logs out of READMEs unless requested.
- Put investigation/test logs in `tmp/<ticket>/log.md` as concise action/result entries.
- Before saying docs are updated, reread the changed section from a new user's perspective.

## Todos and plans

- Do not manually create or overwrite `~/.pi/todos` or `.pi/todos` files.
- Use the todo tool or `/plan` workflow for task state.
- If the todo UI shows an unexpected empty state, check cwd and `PI_TODO_PATH` before writing or moving files.
