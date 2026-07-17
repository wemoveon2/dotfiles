import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const STATUS_KEY = "total-cost";
const SESSION_ROOT = join(homedir(), ".pi", "agent", "sessions");

type Totals = {
  cost: number;
  messages: number;
  files: number;
};

type UsageSummary = {
  cost: number;
  messages: number;
};

function sessionFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];

  const out: string[] = [];
  const stack = [dir];

  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const entry of readdirSync(current)) {
      const full = join(current, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) {
        stack.push(full);
      } else if (stat.isFile() && full.endsWith(".jsonl")) {
        out.push(full);
      }
    }
  }

  return out;
}

function finiteNumber(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function addUsage(totals: Totals, usage: UsageSummary) {
  totals.cost += usage.cost;
  totals.messages += usage.messages;
}

function assistantMessageUsage(message: AssistantMessage): UsageSummary | undefined {
  const cost = finiteNumber(message.usage?.cost?.total);
  if (cost === undefined) return undefined;

  return { cost, messages: 1 };
}

function subagentDetailsUsage(details: unknown): UsageSummary {
  const results = (details as { results?: unknown[] } | undefined)?.results;
  if (!Array.isArray(results)) return { cost: 0, messages: 0 };

  return results.reduce<UsageSummary>(
    (total, result) => {
      const usage = subagentResultUsage(result);
      total.cost += usage.cost;
      total.messages += usage.messages;
      return total;
    },
    { cost: 0, messages: 0 },
  );
}

function subagentResultUsage(result: unknown): UsageSummary {
  const record = result as { usage?: Record<string, unknown>; messages?: unknown[] } | undefined;
  let cost = finiteNumber(record?.usage?.cost);
  let messages = finiteNumber(record?.usage?.turns);

  if (cost === undefined && messages === undefined) {
    cost = 0;
    messages = 0;

    for (const message of record?.messages ?? []) {
      const messageRecord = message as { role?: string; usage?: { cost?: { total?: unknown } } };
      if (messageRecord.role !== "assistant") continue;

      const messageCost = finiteNumber(messageRecord.usage?.cost?.total);
      if (messageCost !== undefined) {
        cost += messageCost;
        messages += 1;
      }
    }
  }

  cost ??= 0;
  messages ??= cost > 0 ? 1 : 0;

  for (const message of record?.messages ?? []) {
    const messageRecord = message as { role?: string; toolName?: string; details?: unknown };
    if (messageRecord.role !== "toolResult" || messageRecord.toolName !== "subagent") continue;

    const nested = subagentDetailsUsage(messageRecord.details);
    cost += nested.cost;
    messages += nested.messages;
  }

  return { cost, messages };
}

function subagentToolResultUsage(message: unknown): UsageSummary | undefined {
  const record = message as { role?: string; toolName?: string; details?: unknown };
  if (record.role !== "toolResult" || record.toolName !== "subagent") return undefined;

  const usage = subagentDetailsUsage(record.details);
  if (usage.cost === 0 && usage.messages === 0) return undefined;
  return usage;
}

function readPersistedTotals(): Totals {
  const totals: Totals = { cost: 0, messages: 0, files: 0 };

  for (const file of sessionFiles(SESSION_ROOT)) {
    totals.files++;

    const lines = readFileSync(file, "utf8").split("\n");
    for (const line of lines) {
      if (!line.trim()) continue;

      try {
        const entry = JSON.parse(line);
        if (entry.type !== "message") continue;

        if (entry.message?.role === "assistant") {
          const usage = assistantMessageUsage(entry.message as AssistantMessage);
          if (usage) addUsage(totals, usage);
          continue;
        }

        const subagentUsage = subagentToolResultUsage(entry.message);
        if (subagentUsage) addUsage(totals, subagentUsage);
      } catch {
        // Ignore partially-written/corrupt lines.
      }
    }
  }

  return totals;
}

function formatCost(cost: number): string {
  if (cost >= 100) return `$${cost.toFixed(0)}`;
  if (cost >= 10) return `$${cost.toFixed(1)}`;
  return `$${cost.toFixed(2)}`;
}

function setStatus(ctx: ExtensionContext, totals: Totals) {
  ctx.ui.setStatus(STATUS_KEY, ctx.ui.theme.fg("dim", `total ${formatCost(totals.cost)}`));
}

export default function (pi: ExtensionAPI) {
  let totals: Totals = { cost: 0, messages: 0, files: 0 };

  const refresh = (ctx: ExtensionContext) => {
    totals = readPersistedTotals();
    setStatus(ctx, totals);
  };

  pi.on("session_start", async (_event, ctx) => {
    refresh(ctx);
  });

  pi.on("message_end", async (event, ctx) => {
    if (event.message.role === "assistant") {
      const usage = assistantMessageUsage(event.message as AssistantMessage);
      if (usage && usage.cost > 0) {
        addUsage(totals, usage);
        setStatus(ctx, totals);
      }
      return;
    }

    const subagentUsage = subagentToolResultUsage(event.message);
    if (subagentUsage) {
      addUsage(totals, subagentUsage);
      setStatus(ctx, totals);
    }
  });

  pi.registerCommand("total-cost", {
    description: "Refresh and show total cost across saved pi sessions",
    handler: async (_args, ctx) => {
      refresh(ctx);
      ctx.ui.notify(
        `Total pi cost: ${formatCost(totals.cost)} across ${totals.messages} assistant turns in ${totals.files} session files, including subagents`,
        "info",
      );
    },
  });
}
