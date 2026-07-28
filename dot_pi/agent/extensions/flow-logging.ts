import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { chmod, mkdir, open } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

const LOG_VERSION = 1;
const LOGGED_TOOLS = new Set(["flow", "trace"]);

type JsonRecord = Record<string, unknown>;

interface PendingCall {
  args: unknown;
  cwd?: string;
  logPath: string;
  sessionFile?: string;
  startedAt: string;
  startedAtMs: number;
  toolCallId: string;
  toolName: string;
}

function resolveRunRoot(): string {
  const configured = process.env.PI_HARNESS_RUN_ROOT?.trim();
  if (!configured) return join(homedir(), ".pi", "agent", "harness-runs");
  if (configured === "~") return homedir();
  if (configured.startsWith("~/")) return join(homedir(), configured.slice(2));
  return resolve(configured);
}

function safeName(value: string): string {
  const sanitized = value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return (sanitized || "call").slice(0, 100);
}

function serialize(record: JsonRecord): string {
  return `${JSON.stringify(record, (_key, value) =>
    typeof value === "bigint" ? value.toString() : value)}\n`;
}

async function appendRecords(filePath: string, records: JsonRecord[], runRoot: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  await chmod(runRoot, 0o700);
  await chmod(dirname(filePath), 0o700);
  const handle = await open(filePath, "a", 0o600);
  try {
    await handle.chmod(0o600);
    await handle.writeFile(records.map(serialize).join(""), "utf8");
  } finally {
    await handle.close();
  }
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : undefined;
}

function requestedFlows(args: unknown): Record<string, unknown>[] {
  const flow = asObject(args)?.flow;
  return Array.isArray(flow) ? flow.map(asObject).filter((item): item is Record<string, unknown> => Boolean(item)) : [];
}

function conciseRequest(toolName: string, args: unknown): unknown {
  const source = asObject(args);
  if (!source) return undefined;
  const keys = toolName === "flow"
    ? ["type", "aim", "complexity", "cwd"]
    : ["intent", "complexity", "cwd"];
  const summarize = (item: Record<string, unknown>) => Object.fromEntries(
    keys.filter((key) => item[key] !== undefined).map((key) => [key, item[key]]),
  );
  if (toolName === "flow") return requestedFlows(args).map(summarize);
  return summarize(source);
}

function childStatus(result: Record<string, unknown>): "ok" | "error" {
  if (result.status === "error" || result.status === "skipped") return "error";
  if (typeof result.exitCode === "number" && result.exitCode !== 0) return "error";
  if (result.stopReason === "error" || result.stopReason === "aborted") return "error";
  return "ok";
}

function summarizeChild(result: Record<string, unknown>): JsonRecord {
  return Object.fromEntries([
    ["type", result.type], ["aim", result.aim], ["status", childStatus(result)],
    ["exitCode", result.exitCode], ["stopReason", result.stopReason],
    ["model", result.model], ["usage", result.usage],
    ["auditParentType", result.auditParentType], ["auditLoopGroupId", result.auditLoopGroupId],
  ].filter(([, value]) => value !== undefined));
}

function matchRequested(
  result: Record<string, unknown>,
  requests: Record<string, unknown>[],
  used: Set<number>,
): unknown {
  const index = requests.findIndex((request, candidate) =>
    !used.has(candidate) && request.type === result.type &&
    (request.aim === undefined || result.aim === undefined || request.aim === result.aim));
  if (index < 0) return undefined;
  used.add(index);
  const concise = conciseRequest("flow", { flow: [requests[index]] });
  return Array.isArray(concise) ? concise[0] : undefined;
}

export default function flowLoggingExtension(pi: ExtensionAPI): void {
  const runRoot = resolveRunRoot();
  const flowRoot = join(runRoot, "flow");
  const indexPath = join(runRoot, "index.jsonl");
  const pending = new Map<string, PendingCall>();
  let queue: Promise<void> = Promise.resolve();

  const reportError = (operation: string, error: unknown): void => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[flow-logging] ${operation}: ${message}`);
  };

  const tryAppend = async (filePath: string, records: JsonRecord[], operation: string): Promise<void> => {
    try {
      await mkdir(runRoot, { recursive: true, mode: 0o700 });
      await appendRecords(filePath, records, runRoot);
    } catch (error) {
      reportError(operation, error);
    }
  };

  const enqueue = (operation: () => Promise<void>): Promise<void> => {
    const next = queue.then(operation, operation);
    queue = next.catch((error) => reportError("queued write", error));
    return next.catch(() => undefined);
  };

  const makeSummary = (
    call: PendingCall,
    results: Record<string, unknown>[],
    status: "ok" | "error" | "interrupted",
    extra: JsonRecord = {},
  ): JsonRecord => {
    const children = results.map(summarizeChild);
    return {
      version: LOG_VERSION,
      type: "flow",
      recordType: "summary",
      timestamp: new Date().toISOString(),
      toolName: call.toolName,
      toolCallId: call.toolCallId,
      startedAt: call.startedAt,
      durationMs: Math.max(0, Date.now() - call.startedAtMs),
      status,
      resultCount: results.length,
      successCount: children.filter((child) => child.status === "ok").length,
      errorCount: children.filter((child) => child.status === "error").length,
      children,
      logFile: relative(runRoot, call.logPath),
      cwd: call.cwd,
      sessionFile: call.sessionFile,
      ...extra,
    };
  };

  pi.on("tool_execution_start", async (event, ctx) => {
    if (!LOGGED_TOOLS.has(event.toolName)) return;
    await enqueue(async () => {
      const startedAtMs = Date.now();
      const startedAt = new Date(startedAtMs).toISOString();
      const stamp = startedAt.replace(/[:.]/g, "-");
      const call: PendingCall = {
        args: event.args,
        cwd: ctx.cwd,
        logPath: join(flowRoot, `${stamp}-${safeName(event.toolName)}-${safeName(event.toolCallId)}-${process.pid}.jsonl`),
        sessionFile: ctx.sessionManager?.getSessionFile(),
        startedAt,
        startedAtMs,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      };
      pending.set(event.toolCallId, call);
      await tryAppend(call.logPath, [{
        version: LOG_VERSION,
        recordType: "start",
        timestamp: startedAt,
        toolName: event.toolName,
        toolCallId: event.toolCallId,
        request: conciseRequest(event.toolName, event.args),
        cwd: call.cwd,
        sessionFile: call.sessionFile,
      }], "write start record");
    });
  });

  pi.on("tool_execution_end", async (event, ctx) => {
    if (!LOGGED_TOOLS.has(event.toolName)) return;
    await enqueue(async () => {
      let call = pending.get(event.toolCallId);
      if (!call) {
        const now = Date.now();
        const timestamp = new Date(now).toISOString();
        call = {
          args: undefined,
          cwd: ctx.cwd,
          logPath: join(flowRoot, `${timestamp.replace(/[:.]/g, "-")}-${safeName(event.toolName)}-${safeName(event.toolCallId)}-${process.pid}.jsonl`),
          sessionFile: ctx.sessionManager?.getSessionFile(),
          startedAt: timestamp,
          startedAtMs: now,
          toolCallId: event.toolCallId,
          toolName: event.toolName,
        };
        await tryAppend(call.logPath, [{
          version: LOG_VERSION, recordType: "start", timestamp,
          toolName: event.toolName, toolCallId: event.toolCallId, recoveredWithoutStart: true,
        }], "write recovered start record");
      }

      try {
        const toolResult = asObject(event.result);
        const details = asObject(toolResult?.details);
        const rawResults = details?.results;
        const results = Array.isArray(rawResults)
          ? rawResults.map(asObject).filter((item): item is Record<string, unknown> => Boolean(item))
          : [];
        const requests = requestedFlows(call.args);
        const usedRequests = new Set<number>();
        const resultRecords: JsonRecord[] = results.map((result, resultIndex) => {
          const requested = call.toolName === "flow" ? matchRequested(result, requests, usedRequests) : undefined;
          return {
            version: LOG_VERSION,
            recordType: "result",
            timestamp: new Date().toISOString(),
            toolName: call.toolName,
            toolCallId: call.toolCallId,
            resultIndex,
            ...(requested === undefined ? {} : { requested }),
            result,
          };
        });
        const missingStructuredDetails = !Array.isArray(rawResults);
        if (missingStructuredDetails) {
          resultRecords.push({
            version: LOG_VERSION,
            recordType: "result",
            timestamp: new Date().toISOString(),
            toolName: call.toolName,
            toolCallId: call.toolCallId,
            resultIndex: null,
            missingStructuredDetails: true,
            toolResult: event.result,
          });
        }
        const status = event.isError || missingStructuredDetails || results.some((result) => childStatus(result) === "error")
          ? "error"
          : "ok";
        const summary = makeSummary(call, results, status, {
          toolExecutionError: event.isError,
          missingStructuredDetails,
        });
        await tryAppend(call.logPath, [...resultRecords, summary], "write result and summary records");
        await tryAppend(indexPath, [summary], "write summary index record");
      } finally {
        pending.delete(event.toolCallId);
      }
    });
  });

  pi.on("session_shutdown", async (event) => {
    await enqueue(async () => {
      for (const call of pending.values()) {
        const summary = makeSummary(call, [], "interrupted", { shutdownReason: event.reason });
        await tryAppend(call.logPath, [summary], "write shutdown summary record");
        await tryAppend(indexPath, [summary], "write shutdown index record");
      }
      pending.clear();
    });
  });
}
