import { CONFIG_DIR_NAME, getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

interface VerifyCommand {
	command: string;
	timeoutMs?: number;
}

interface VerifyConfig {
	enabled?: boolean;
	commands?: Array<string | VerifyCommand>;
	timeoutMs?: number;
	maxOutputChars?: number;
	followUpPrompt?: string;
}

interface NormalizedConfig {
	enabled: boolean;
	commands: VerifyCommand[];
	timeoutMs: number;
	maxOutputChars: number;
	followUpPrompt: string;
}

interface VerifyFailure {
	command: string;
	code: number;
	output: string;
}

const DEFAULT_COMMAND = "git diff --check";

const DEFAULT_CONFIG: NormalizedConfig = {
	enabled: true,
	commands: [{ command: DEFAULT_COMMAND }],
	timeoutMs: 30_000,
	maxOutputChars: 4_000,
	followUpPrompt:
		"Verify-on-edit detected validation failures after recent changes. Inspect the concise output below, fix the issue, and rerun the relevant checks before reporting completion.",
};

const MUTATING_TOOL_NAMES = new Set(["write", "edit", "patch", "delete"]);
const MUTATING_BASH_PATTERNS = [
	/>|>>|\|\s*tee\b/,
	/\b(cat|python|python3|node|ruby|perl|awk|sh|bash)\b[\s\S]*\b(>|writeFile|write_file|open\s*\([^)]*["']w)/,
	/\b(rm|mv|cp|install|touch|mkdir|rmdir|chmod|chown|ln|truncate)\b/,
	/\b(git\s+(apply|commit|merge|rebase|reset|checkout|switch|restore|stash|clean|am))\b/,
	/\b(npm|pnpm|yarn|bun|pip|pip3|go|cargo)\s+(install|add|remove|update|mod|fmt|generate)\b/,
];

function readConfigFile(path: string): Partial<VerifyConfig> {
	if (!existsSync(path)) return {};
	try {
		return JSON.parse(readFileSync(path, "utf8")) as Partial<VerifyConfig>;
	} catch (error) {
		console.error(`[verify-on-edit] Could not parse ${path}: ${String(error)}`);
		return {};
	}
}

function normalizeCommands(commands: VerifyConfig["commands"]): VerifyCommand[] | undefined {
	if (!Array.isArray(commands)) return undefined;
	const normalized = commands
		.map((entry) => {
			if (typeof entry === "string") return { command: entry };
			if (entry && typeof entry.command === "string") {
				return { command: entry.command, timeoutMs: entry.timeoutMs };
			}
			return undefined;
		})
		.filter((entry): entry is VerifyCommand => Boolean(entry?.command.trim()));
	return normalized.length > 0 ? normalized : undefined;
}

function mergeConfig(base: NormalizedConfig, overrides: Partial<VerifyConfig>): NormalizedConfig {
	return {
		enabled: overrides.enabled ?? base.enabled,
		commands: normalizeCommands(overrides.commands) ?? base.commands,
		timeoutMs: overrides.timeoutMs ?? base.timeoutMs,
		maxOutputChars: overrides.maxOutputChars ?? base.maxOutputChars,
		followUpPrompt: overrides.followUpPrompt ?? base.followUpPrompt,
	};
}

function loadConfig(ctx: ExtensionContext): NormalizedConfig {
	const globalConfigPath = join(getAgentDir(), "verify.json");
	const projectConfigPath = join(ctx.cwd, CONFIG_DIR_NAME, "verify.json");
	let config = mergeConfig(DEFAULT_CONFIG, readConfigFile(globalConfigPath));
	if (ctx.isProjectTrusted()) {
		config = mergeConfig(config, readConfigFile(projectConfigPath));
	}
	return config;
}

function asCommand(input: Record<string, unknown>): string {
	const command = input.command ?? input.cmd ?? input.c;
	return typeof command === "string" ? command : "";
}

function looksLikeMutatingBash(command: string): boolean {
	return MUTATING_BASH_PATTERNS.some((pattern) => pattern.test(command));
}

function isBatchMutation(input: Record<string, unknown>): boolean {
	const ops = input.o ?? input.ops;
	if (!Array.isArray(ops)) return false;
	return ops.some((raw) => {
		if (!raw || typeof raw !== "object") return false;
		const op = raw as Record<string, unknown>;
		const kind = op.o ?? op.tool ?? op.t;
		if (typeof kind !== "string") return false;
		if (MUTATING_TOOL_NAMES.has(kind)) return true;
		return kind === "bash" && looksLikeMutatingBash(asCommand(op));
	});
}

function isTrackedMutation(toolName: string, input: Record<string, unknown>): boolean {
	if (MUTATING_TOOL_NAMES.has(toolName)) return true;
	if (toolName === "bash") return looksLikeMutatingBash(asCommand(input));
	if (toolName === "batch") return isBatchMutation(input);
	return false;
}

function trimOutput(text: string, maxChars: number): string {
	const normalized = text.trim();
	if (normalized.length <= maxChars) return normalized;
	return `${normalized.slice(0, maxChars)}\n... [truncated by verify-on-edit]`;
}

function formatFailures(failures: VerifyFailure[], maxOutputChars: number): string {
	return failures
		.map((failure) => {
			const output = trimOutput(failure.output || "(no output)", maxOutputChars);
			return `$ ${failure.command}\nexit ${failure.code}\n${output}`;
		})
		.join("\n\n");
}

function usesOnlyDefaultCommand(config: NormalizedConfig): boolean {
	return config.commands.length === 1 && config.commands[0].command === DEFAULT_COMMAND;
}

async function resolveVerificationCwd(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	config: NormalizedConfig,
): Promise<string | undefined> {
	const result = await pi.exec("/bin/bash", ["-lc", "git rev-parse --show-toplevel"], {
		cwd: ctx.cwd,
		timeout: 5_000,
		signal: ctx.signal,
	});
	if (result.code === 0) {
		return result.stdout.trim().split(/\r?\n/)[0] || ctx.cwd;
	}
	return usesOnlyDefaultCommand(config) ? undefined : ctx.cwd;
}

async function runVerification(pi: ExtensionAPI, ctx: ExtensionContext, config: NormalizedConfig): Promise<VerifyFailure[]> {
	const cwd = await resolveVerificationCwd(pi, ctx, config);
	if (!cwd) return [];

	const failures: VerifyFailure[] = [];
	for (const entry of config.commands) {
		const timeout = entry.timeoutMs ?? config.timeoutMs;
		const result = await pi.exec("/bin/bash", ["-lc", entry.command], { cwd, timeout, signal: ctx.signal });
		if (result.code !== 0) {
			failures.push({
				command: entry.command,
				code: result.killed ? -1 : result.code,
				output: [result.stdout, result.stderr].filter(Boolean).join("\n"),
			});
		}
	}
	return failures;
}

export default function verifyOnEdit(pi: ExtensionAPI) {
	const mutatingCalls = new Set<string>();
	let pendingVerification = false;
	let verifying = false;

	pi.on("tool_call", (event) => {
		if (isTrackedMutation(event.toolName, event.input)) {
			mutatingCalls.add(event.toolCallId);
		}
	});

	pi.on("tool_result", (event) => {
		if (!mutatingCalls.delete(event.toolCallId)) return;
		if (!event.isError) {
			pendingVerification = true;
		}
	});

	pi.on("agent_settled", async (_event, ctx) => {
		if (!pendingVerification || verifying) return;
		pendingVerification = false;
		const config = loadConfig(ctx);
		if (!config.enabled || config.commands.length === 0) return;

		verifying = true;
		try {
			const failures = await runVerification(pi, ctx, config);
			if (failures.length === 0) return;

			const output = formatFailures(failures, config.maxOutputChars);
			const message = `${config.followUpPrompt}\n\n${output}`;
			if (ctx.hasUI) {
				ctx.ui.notify("verify-on-edit failed; queued follow-up", "warning");
			}
			pi.sendUserMessage(message, { deliverAs: "followUp" });
		} catch (error) {
			const message = `${config.followUpPrompt}\n\nverify-on-edit internal error: ${String(error)}`;
			if (ctx.hasUI) {
				ctx.ui.notify("verify-on-edit failed internally; queued follow-up", "warning");
			}
			pi.sendUserMessage(message, { deliverAs: "followUp" });
		} finally {
			verifying = false;
		}
	});
}
