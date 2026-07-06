# Improvement Taxonomy: Session Signals → Pi Levers

Pi is deliberately minimal; almost everything is customized through six levers. Map each confirmed finding to the cheapest lever that fixes it.

| Lever | What it is | When to reach for it |
|---|---|---|
| **AGENTS.md** | Project/user instructions loaded at startup (`~/.pi/agent/AGENTS.md`, parent dirs, cwd) | Recurring behavioral corrections, project conventions the model keeps violating |
| **SYSTEM.md** | Replace or append to the default system prompt per-project | Deep, always-on behavioral changes AGENTS.md can't achieve |
| **Skills** | SKILL.md directories (`~/.pi/agent/skills/`, project `.pi/skills/`) — loaded on demand | Multi-step procedures the model reinvents (badly) each time |
| **Prompt templates** | Reusable parameterized prompts | The user types near-identical prompts repeatedly |
| **Extensions** | TypeScript hooks into the harness (tools, events, context mutation, custom compaction) | New tools, guardrails, workflow automation, compaction behavior |
| **Settings / model** | settings.json, `/model`, thinking level, auto-compaction config | Cost, context limits, wrong model for the task type |

## Signal → recommendation patterns

### Recurring user corrections (same theme, multiple sessions)
The highest-value signal. The correction text is nearly the AGENTS.md rule already.
- "stop using npm, we use pnpm" → AGENTS.md: `Use pnpm, never npm.`
- "run the tests before saying you're done" → AGENTS.md rule, or an extension that runs the test command on a turn-end hook and injects failures back into context.
- Corrections about *how* to do a procedure (release process, migration steps) → a skill, not an AGENTS.md line — procedures belong in on-demand context, not the always-loaded prompt.

### High tool error rate / error bursts
Read the burst. Common diagnoses:
- Model guessing at project structure (wrong paths, wrong commands) → AGENTS.md section describing layout and canonical commands (`build: make X`, `test: pytest -q`, ...).
- Missing capability being emulated painfully through bash (e.g., repeated `curl` against an internal API, awkward DB poking) → extension adding a proper tool with typed arguments and clean output.
- Environment issues (missing deps, wrong versions) → AGENTS.md note or a setup skill.
- Same edit failing repeatedly → often stale file state; recommend the model re-read before editing (AGENTS.md) or check whether an extension is mutating files behind the model's back.

### Repeated bash commands
3+ uses of the same command shape means the model rebuilds the same workflow every session.
- Read-only informational commands (log greps, status checks) → cheap: AGENTS.md documents the one-liner. Better if output needs shaping: extension tool that returns a concise, model-friendly summary instead of raw dumps.
- Multi-command sequences that always occur together → skill or extension tool that does the sequence atomically.

### Repeated user-prompt prefixes
The user is hand-typing a template. → Prompt template with the variable parts as parameters. If the prompt also encodes procedure ("review this PR: first look at..., then..."), pair the template with a skill.

### Oversized tool results / high context peak / low cache-read ratio
Context bloat is the main cost and quality killer.
- Huge file reads → AGENTS.md guidance to read selectively (ranges, grep-first), or an extension that truncates/summarizes tool output over a threshold.
- Verbose build/test output → extension tool wrapping the command and returning only failures + summary.
- Low cache-read ratio (<0.7 on long sessions) usually means context is being reordered or mutated between turns — check extensions that inject content, and check compaction frequency.
- Context peak near the model limit with frequent compactions → consider a larger-context model for this project, or more aggressive early summarization via a compaction extension.

### Compactions followed by corrections/errors
Compaction dropped needed state.
- Note what got lost (file paths? decisions? task list?) → custom compaction via extension that pins those categories (pi's default already tracks readFiles/modifiedFiles in `details`; extensions can carry more).
- Alternatively: encourage shorter sessions per task, or a skill that has the model maintain a running TODO/state file on disk so state survives compaction for free.

### Abandoned branches / many leaves
Each rewind is a failure the user routed around. Read the entries before each branch point. Diagnoses follow the same patterns above; branching frequency is a severity multiplier.

### stopReason anomalies
- `length` → responses truncated; raise max tokens in settings or the model is dumping too much (AGENTS.md: be concise in prose, don't inline whole files).
- `error` with provider errors → note reliability per provider; possibly recommend fallback model config.
- `aborted` clusters → the user kept killing runs; read what the model was doing — usually runaway wrong-direction work that better up-front instructions or a planning skill would prevent.

### Model/thinking-level churn
Frequent mid-session model switches suggest no model fits the whole workflow. Look at *when* switches happen (e.g., switches to a stronger model at debugging time) → recommend per-task-type defaults, or splitting workflows into sessions with the right model from the start. Attribute error/cost stats per model before recommending.

### Cost outliers
Decompose: is it context size (bloat findings), turn count (error loops, corrections), or model price (per_model breakdown)? Fix the cause, not the symptom — switching to a cheaper model on top of a bloated context just makes failures cheaper.

## Writing the recommendation

Each recommendation must include the artifact itself:
- AGENTS.md → the exact lines to append.
- Skill → proposed name, description (trigger conditions), and outline of the SKILL.md body.
- Prompt template → the template text with parameters marked.
- Extension → what it hooks (tool registration, event, compaction), its input/output contract, and a short behavior sketch. Offer to scaffold the TypeScript.
- Settings → the exact key/value.

Rank by (frequency × cost of the failure) ÷ effort to implement. AGENTS.md lines are near-free; extensions are the most expensive — recommend them only when instructions demonstrably haven't worked or a real capability is missing.
