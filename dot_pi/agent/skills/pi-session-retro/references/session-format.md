# Pi Session File Format (condensed)

Full docs: `pi-mono/packages/coding-agent/docs/session-format.md` in the pi repo.

JSONL, one JSON object per line. Location: `~/.pi/agent/sessions/--<path>--/<timestamp>_<uuid>.jsonl` (`<path>` = cwd with `/` → `-`).

## Structure

- Line 1: `SessionHeader` — `{"type":"session","version":3,"id":uuid,"timestamp":iso,"cwd":path,"parentSession"?:path}`. Not part of the tree.
- All other entries extend: `{type, id (8-char hex), parentId (null for first), timestamp (ISO)}`.
- Entries form a **tree** via `id`/`parentId`. Branching = new child of an earlier entry. Current position = "leaf". File order = append order, so the last childless entry is the active leaf. Context sent to the LLM = walk leaf → root.
- Version 3 is current (v1 linear, v2 tree, v3 renamed `hookMessage` role to `custom`); old files auto-migrate on load, so on-disk files may be older versions.

## Entry types

| type | Key fields | Notes |
|---|---|---|
| `message` | `message: AgentMessage` | The conversation itself |
| `model_change` | `provider`, `modelId` | User switched models |
| `thinking_level_change` | `thinkingLevel` | |
| `compaction` | `summary`, `firstKeptEntryId`, `tokensBefore`, `details?` (`{readFiles, modifiedFiles}`), `fromHook?` | Context was summarized; lossy |
| `branch_summary` | `fromId`, `summary`, `details?` | Created on `/tree` branch switch; summarizes abandoned path |
| `custom` | `customType`, `data` | Extension state; NOT in LLM context |
| `custom_message` | `customType`, `content`, `display`, `details?` | Extension-injected; IS in LLM context |
| `label` | `targetId`, `label` | User bookmark |
| `session_info` | `name` | Display name |

## AgentMessage roles (inside `message` entries)

- **user**: `content` = string or `[{type:"text"|"image",...}]`, `timestamp` (unix ms).
- **assistant**: `content` = array of `{type:"text",text}` / `{type:"thinking",thinking}` / `{type:"toolCall",id,name,arguments}`; plus `provider`, `model`, `usage`, `stopReason` (`stop|length|toolUse|error|aborted`), `errorMessage?`.
- **toolResult**: `toolCallId`, `toolName`, `content`, `isError`, `details?`.
- **bashExecution**: user-run shell (`!` prefix): `command`, `output`, `exitCode`, `truncated`; `excludeFromContext: true` means `!!` prefix (not sent to model — exclude from model-behavior stats).
- **custom**: extension message; `customType`, `content`, `display`.
- **branchSummary** / **compactionSummary**: summary text as seen by the model.

## Usage object (on assistant messages)

`{input, output, cacheRead, cacheWrite, totalTokens, cost: {input, output, cacheRead, cacheWrite, total}}` — token counts and USD cost per turn. `input + cacheRead` ≈ context size that turn.

## Gotchas for analysis

- Don't just read lines top-to-bottom as a conversation — abandoned branches are interleaved in the file. Compute the active path first.
- A `toolResult`'s `toolName` may be absent in some versions; join on `toolCallId` against the assistant's `toolCall` blocks.
- `compaction` means everything before `firstKeptEntryId` reaches the model only as the summary text — behavior after that point may reflect missing context.
- Sessions can contain multiple models; attribute per-turn stats to `message.model`.
