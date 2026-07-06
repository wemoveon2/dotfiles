#!/usr/bin/env python3
"""Analyze pi coding-agent session JSONL files for harness-improvement signals.

Usage:
  analyze_session.py FILE_OR_DIR [FILE_OR_DIR ...] [--json OUT.json] [--show ENTRY_ID]

Parses the session tree (id/parentId), computes metrics on the *active path*
(root -> most recent leaf) plus branch/abandonment stats on the full tree,
and flags entry IDs worth reading manually.

No dependencies beyond the Python 3 stdlib.
"""

import argparse
import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

CORRECTION_PATTERNS = [
    r"^\s*no[,.\s!]", r"\bnot what i\b", r"\bthat'?s wrong\b", r"\bundo\b",
    r"\brevert\b", r"\bstop\b", r"\bdon'?t\b.{0,40}\b(do|use|touch|change)\b",
    r"\bactually[, ]", r"\byou (broke|deleted|removed|missed|ignored)\b",
    r"\bwhy did you\b", r"\bi (said|told you|asked)\b", r"\btry again\b",
    r"\bwrong (file|approach|direction)\b", r"\bstill (broken|failing|wrong)\b",
]
CORRECTION_RE = re.compile("|".join(CORRECTION_PATTERNS), re.IGNORECASE)

LARGE_TOOL_RESULT_CHARS = 20_000     # ~5k tokens; likely context bloat
ERROR_BURST_MIN = 3                  # consecutive failed tool calls
REPEATED_CMD_MIN = 3                 # same normalized bash command N+ times
PROMPT_PREFIX_MIN = 3                # same user-prompt prefix N+ times


# ---------------------------------------------------------------- parsing

def load_session(path):
    header, entries = None, []
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        for lineno, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                print(f"warning: {path}:{lineno} unparseable line skipped", file=sys.stderr)
                continue
            if obj.get("type") == "session":
                header = obj
            else:
                entries.append(obj)
    return header, entries


def active_path(entries):
    """Return (path_entries, leaves). Active leaf = entry with no children
    that was appended last (max file order). Path is root->leaf."""
    by_id = {e["id"]: e for e in entries if "id" in e}
    children = defaultdict(list)
    for e in entries:
        if e.get("parentId"):
            children[e["parentId"]].append(e["id"])
    leaves = [e for e in entries if "id" in e and not children.get(e["id"])]
    if not leaves:
        return [], []
    leaf = leaves[-1]  # file order == append order; last leaf is current
    path, cur = [], leaf
    while cur is not None:
        path.append(cur)
        cur = by_id.get(cur.get("parentId"))
    path.reverse()
    return path, leaves


def text_of(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return " ".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")
    return ""


def normalize_cmd(cmd):
    """Collapse a bash command to a shape: first two tokens + flag skeleton."""
    tokens = cmd.strip().split()
    if not tokens:
        return ""
    head = tokens[:2]
    flags = sorted(t for t in tokens[2:] if t.startswith("-"))
    return " ".join(head + flags)[:80]


def ts_ms(msg):
    t = msg.get("timestamp")
    return t if isinstance(t, (int, float)) else None


# ---------------------------------------------------------------- analysis

def analyze(path_str, header, entries):
    path, leaves = active_path(entries)
    m = {
        "file": path_str,
        "session_id": (header or {}).get("id"),
        "cwd": (header or {}).get("cwd"),
        "entries_total": len(entries),
        "entries_active_path": len(path),
        "leaves": len(leaves),
        "abandoned_entries": len(entries) - len(path),
        "flagged": [],  # {id, reason}
    }

    usage = Counter()
    cost_total = 0.0
    per_model = defaultdict(lambda: {"turns": 0, "cost": 0.0, "tool_errors": 0, "tool_calls": 0})
    current_model = None
    tool_calls = Counter()
    tool_errors = Counter()
    toolcall_names = {}          # toolCallId -> name (from assistant msgs)
    user_msgs, corrections = 0, []
    error_run, error_bursts = [], []
    large_results = []
    bash_cmds = Counter()
    prompt_prefixes = Counter()
    compactions, model_changes, thinking_changes = [], [], []
    stop_reasons = Counter()
    first_ts = last_ts = None
    context_peak = 0

    for e in path:
        et = e.get("type")

        if et == "model_change":
            current_model = f'{e.get("provider")}/{e.get("modelId")}'
            model_changes.append({"id": e.get("id"), "model": current_model})
            continue
        if et == "thinking_level_change":
            thinking_changes.append({"id": e.get("id"), "level": e.get("thinkingLevel")})
            continue
        if et == "compaction":
            compactions.append({"id": e.get("id"), "tokensBefore": e.get("tokensBefore"),
                                "fromHook": bool(e.get("fromHook"))})
            m["flagged"].append({"id": e.get("id"), "reason": "compaction — check for lost context after this point"})
            continue
        if et == "branch_summary":
            m["flagged"].append({"id": e.get("fromId") or e.get("id"),
                                 "reason": "branch point — read what preceded the rewind"})
            continue
        if et != "message":
            continue

        msg = e.get("message", {})
        role = msg.get("role")
        t = ts_ms(msg)
        if t:
            first_ts = first_ts or t
            last_ts = t

        if role == "user":
            user_msgs += 1
            txt = text_of(msg.get("content"))
            if CORRECTION_RE.search(txt):
                corrections.append({"id": e.get("id"), "text": txt[:160]})
                m["flagged"].append({"id": e.get("id"), "reason": f"user correction: {txt[:80]!r}"})
            prefix = " ".join(txt.split()[:5]).lower()
            if prefix:
                prompt_prefixes[prefix] += 1

        elif role == "assistant":
            u = msg.get("usage") or {}
            for k in ("input", "output", "cacheRead", "cacheWrite"):
                usage[k] += u.get(k, 0) or 0
            cost_total += ((u.get("cost") or {}).get("total") or 0)
            context_peak = max(context_peak, (u.get("input", 0) or 0) + (u.get("cacheRead", 0) or 0))
            model = msg.get("model") or current_model or "unknown"
            current_model = model
            pm = per_model[model]
            pm["turns"] += 1
            pm["cost"] += ((u.get("cost") or {}).get("total") or 0)
            sr = msg.get("stopReason")
            if sr:
                stop_reasons[sr] += 1
                if sr in ("error", "aborted", "length"):
                    m["flagged"].append({"id": e.get("id"),
                                         "reason": f"assistant stopReason={sr}"
                                                   + (f" ({str(msg.get('errorMessage'))[:80]})" if msg.get("errorMessage") else "")})
            for b in msg.get("content", []) if isinstance(msg.get("content"), list) else []:
                if isinstance(b, dict) and b.get("type") == "toolCall":
                    tool_calls[b.get("name", "?")] += 1
                    toolcall_names[b.get("id")] = b.get("name", "?")
                    pm["tool_calls"] += 1
                    if b.get("name") == "bash":
                        cmd = (b.get("arguments") or {}).get("cmd") or (b.get("arguments") or {}).get("command") or ""
                        if cmd:
                            bash_cmds[normalize_cmd(cmd)] += 1

        elif role == "toolResult":
            name = msg.get("toolName") or toolcall_names.get(msg.get("toolCallId"), "?")
            size = len(text_of(msg.get("content")))
            if size > LARGE_TOOL_RESULT_CHARS:
                large_results.append({"id": e.get("id"), "tool": name, "chars": size})
                m["flagged"].append({"id": e.get("id"),
                                     "reason": f"oversized tool result ({name}, {size:,} chars) — context bloat"})
            if msg.get("isError"):
                tool_errors[name] += 1
                per_model[current_model or "unknown"]["tool_errors"] += 1
                error_run.append(e.get("id"))
            else:
                if len(error_run) >= ERROR_BURST_MIN:
                    error_bursts.append(list(error_run))
                    m["flagged"].append({"id": error_run[0],
                                         "reason": f"error burst: {len(error_run)} consecutive tool failures"})
                error_run = []

        elif role == "bashExecution" and not msg.get("excludeFromContext"):
            if msg.get("exitCode") not in (0, None):
                tool_errors["bash(user)"] += 1

    if len(error_run) >= ERROR_BURST_MIN:
        error_bursts.append(list(error_run))
        m["flagged"].append({"id": error_run[0],
                             "reason": f"error burst: {len(error_run)} consecutive tool failures"})

    total_calls = sum(tool_calls.values())
    total_errors = sum(v for k, v in tool_errors.items() if k != "bash(user)")
    dur_min = round((last_ts - first_ts) / 60000, 1) if first_ts and last_ts else None

    m.update({
        "duration_minutes": dur_min,
        "user_messages": user_msgs,
        "assistant_turns": sum(pm["turns"] for pm in per_model.values()),
        "tokens": dict(usage),
        "context_peak_tokens": context_peak,
        "cache_read_ratio": round(usage["cacheRead"] / (usage["cacheRead"] + usage["input"]), 3)
                            if (usage["cacheRead"] + usage["input"]) else None,
        "cost_total_usd": round(cost_total, 4),
        "per_model": {k: {**v, "cost": round(v["cost"], 4)} for k, v in per_model.items()},
        "tool_calls": dict(tool_calls),
        "tool_errors": dict(tool_errors),
        "tool_error_rate": round(total_errors / total_calls, 3) if total_calls else None,
        "error_bursts": error_bursts,
        "corrections": corrections,
        "large_tool_results": large_results,
        "repeated_bash_commands": {k: v for k, v in bash_cmds.most_common() if v >= REPEATED_CMD_MIN},
        "repeated_prompt_prefixes": {k: v for k, v in prompt_prefixes.most_common() if v >= PROMPT_PREFIX_MIN},
        "compactions": compactions,
        "model_changes": model_changes,
        "thinking_changes": thinking_changes,
        "stop_reasons": dict(stop_reasons),
    })
    return m


# ---------------------------------------------------------------- output

def print_report(results):
    for m in results:
        print(f"\n=== {os.path.basename(m['file'])} ===")
        print(f"cwd: {m.get('cwd')}   entries: {m['entries_total']} "
              f"(active path {m['entries_active_path']}, abandoned {m['abandoned_entries']}, leaves {m['leaves']})")
        if m.get("duration_minutes") is not None:
            print(f"duration: {m['duration_minutes']} min   user msgs: {m['user_messages']}   "
                  f"assistant turns: {m['assistant_turns']}")
        tk = m["tokens"]
        print(f"tokens: in={tk.get('input',0):,} out={tk.get('output',0):,} "
              f"cacheRead={tk.get('cacheRead',0):,} cacheWrite={tk.get('cacheWrite',0):,} "
              f"| cache-read ratio: {m['cache_read_ratio']} | context peak: {m['context_peak_tokens']:,} "
              f"| cost: ${m['cost_total_usd']}")
        if m["per_model"]:
            for model, pm in m["per_model"].items():
                print(f"  model {model}: {pm['turns']} turns, ${pm['cost']}, "
                      f"{pm['tool_errors']}/{pm['tool_calls']} tool errors")
        print(f"tool calls: {m['tool_calls']}")
        if m["tool_errors"]:
            print(f"tool errors: {m['tool_errors']}  (rate: {m['tool_error_rate']})")
        if m["stop_reasons"]:
            print(f"stop reasons: {m['stop_reasons']}")
        for label, key in [("corrections", "corrections"), ("error bursts", "error_bursts"),
                           ("oversized tool results", "large_tool_results"),
                           ("compactions", "compactions"), ("model changes", "model_changes")]:
            if m[key]:
                print(f"{label}: {len(m[key])}")
        if m["repeated_bash_commands"]:
            print("repeated bash commands (tool/skill candidates):")
            for cmd, n in list(m["repeated_bash_commands"].items())[:8]:
                print(f"  {n}x  {cmd}")
        if m["repeated_prompt_prefixes"]:
            print("repeated prompt prefixes (prompt-template candidates):")
            for p, n in list(m["repeated_prompt_prefixes"].items())[:5]:
                print(f"  {n}x  {p!r}")
        if m["flagged"]:
            print("flagged entries (read these):")
            for f in m["flagged"][:25]:
                print(f"  [{f['id']}] {f['reason']}")
            if len(m["flagged"]) > 25:
                print(f"  ... and {len(m['flagged']) - 25} more (see --json)")

    if len(results) > 1:
        cost = sum(r["cost_total_usd"] for r in results)
        corr = sum(len(r["corrections"]) for r in results)
        errs = Counter()
        for r in results:
            errs.update(r["tool_errors"])
        print(f"\n=== AGGREGATE ({len(results)} sessions) ===")
        print(f"total cost: ${round(cost,2)}   corrections: {corr}   tool errors: {dict(errs)}")
        cmds = Counter()
        for r in results:
            cmds.update(r["repeated_bash_commands"])
        top = [f"{n}x {c}" for c, n in cmds.most_common(5)]
        if top:
            print("cross-session repeated commands: " + "; ".join(top))


def show_entry(files, target_id, context=3):
    for fp in files:
        _, entries = load_session(fp)
        ids = [e.get("id") for e in entries]
        if target_id not in ids:
            continue
        i = ids.index(target_id)
        lo, hi = max(0, i - context), min(len(entries), i + context + 1)
        print(f"--- {fp} entries {lo}..{hi-1} (target [{target_id}]) ---")
        for e in entries[lo:hi]:
            marker = ">>" if e.get("id") == target_id else "  "
            msg = e.get("message", {})
            role = msg.get("role", e.get("type"))
            body = text_of(msg.get("content"))
            if not body and not isinstance(msg.get("content"), list):
                body = json.dumps({k: v for k, v in e.items()
                                   if k not in ("id", "parentId", "timestamp", "type")})[:400]
            if isinstance(msg.get("content"), list):
                calls = [b for b in msg["content"] if isinstance(b, dict) and b.get("type") == "toolCall"]
                for c in calls:
                    body += f"\n      toolCall {c.get('name')}: {json.dumps(c.get('arguments'))[:300]}"
            print(f"{marker}[{e.get('id')}] {role}: {body[:1200]}")
        return
    print(f"entry {target_id} not found in given files", file=sys.stderr)
    sys.exit(1)


def collect_files(paths):
    files = []
    for p in paths:
        if os.path.isdir(p):
            for root, _, names in os.walk(p):
                files += [os.path.join(root, n) for n in names if n.endswith(".jsonl")]
        elif os.path.isfile(p):
            files.append(p)
        else:
            print(f"warning: {p} not found", file=sys.stderr)
    return sorted(files)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("paths", nargs="+", help="session .jsonl files or directories")
    ap.add_argument("--json", metavar="OUT", help="also write full results as JSON")
    ap.add_argument("--show", metavar="ENTRY_ID", help="print transcript around an entry id and exit")
    args = ap.parse_args()

    files = collect_files(args.paths)
    if not files:
        print("no session files found", file=sys.stderr)
        sys.exit(1)

    if args.show:
        show_entry(files, args.show)
        return

    results = []
    for fp in files:
        header, entries = load_session(fp)
        if not entries:
            continue
        results.append(analyze(fp, header, entries))

    print_report(results)
    if args.json:
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2)
        print(f"\nJSON written to {args.json}")


if __name__ == "__main__":
    main()
