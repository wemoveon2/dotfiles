/**
 * Dual Loop Mode Extension
 *
 * User-invoked outer/inner loop coordinator. This extension intentionally
 * coordinates existing Pi capabilities instead of copying them:
 * - plan-mode owns read-only planning policy when available
 * - subagent/flow remain the preferred worker mechanisms
 * - future evidence/verify extensions can be consumed via adapters
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, TextContent } from "@earendil-works/pi-ai";
import { CONFIG_DIR_NAME, getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";

type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
type LoopPhase =
	| "idle"
	| "contract_draft"
	| "awaiting_contract_approval"
	| "inner_execute"
	| "outer_review"
	| "awaiting_route_approval"
	| "complete"
	| "halted"
	| "cancelled";
type LoopRole = "outer" | "inner" | "critic" | "summarizer";
type LoopRoute = "stop" | "tactical_retry" | "strategic_replan" | "ask_user" | "halt";

type SideEffect = "read" | "edit" | "test" | "network-read" | "external-write";

interface ModelBinding {
	provider?: string;
	id?: string;
	thinking?: ThinkingLevel;
}

interface LoopConfig {
	defaults: {
		maxOuterIterations: number;
		maxInnerIterationsPerOuter: number;
		maxMinutes: number;
		requireHumanFinalApproval: boolean;
	};
	models: Partial<Record<LoopRole, ModelBinding>>;
	integrations: {
		planning: string[];
		delegation: string[];
		evidence: string[];
		verification: string[];
		memory: string[];
	};
	toolPolicies: {
		planningTools: string[];
		executionTools: string[];
		safeBashPatterns: string[];
		blockedBashPatterns: string[];
	};
	verification: {
		defaultCommands: string[];
		maxSeconds: number;
	};
}

interface LoopContract {
	id: string;
	goal: string;
	text: string;
	allowedPaths: string[];
	deniedPaths: string[];
	allowedTools: string[];
	allowedSideEffects: SideEffect[];
	verificationCommands: string[];
	requireHumanFinalApproval: boolean;
}

interface RouteRecord {
	at: number;
	phase: LoopPhase;
	route: LoopRoute | "unknown";
	reason: string;
}

interface IntegrationSnapshot {
	planMode: boolean;
	subagent: boolean;
	flow: boolean;
	codegraph: boolean;
	agentmemory: boolean;
	evidenceLedger: boolean;
	verifyOnEdit: boolean;
}

interface RuntimeSnapshot {
	previousTools: string[];
	previousModel: unknown;
	previousThinking: ThinkingLevel;
}

interface LoopState {
	id: string;
	phase: LoopPhase;
	goal: string;
	startedAt: number;
	outerIterations: number;
	innerIterations: number;
	contract?: LoopContract;
	contractDraft?: string;
	lastRunCard?: string;
	lastRoute?: LoopRoute | "unknown";
	routeHistory: RouteRecord[];
	integrations: IntegrationSnapshot;
	config: LoopConfig;
	runtime?: RuntimeSnapshot;
	pendingApproval?: string;
}

const DEFAULT_CONFIG: LoopConfig = {
	defaults: {
		maxOuterIterations: 3,
		maxInnerIterationsPerOuter: 4,
		maxMinutes: 25,
		requireHumanFinalApproval: true,
	},
	models: {},
	integrations: {
		planning: ["plan-mode", "builtin-readonly-fallback"],
		delegation: ["subagent", "flow", "same-session"],
		evidence: ["evidence-ledger", "run-card-only"],
		verification: ["verify-on-edit", "contract-commands"],
		memory: ["agentmemory", "none"],
	},
	toolPolicies: {
		planningTools: [
			"read",
			"bash",
			"grep",
			"find",
			"ls",
			"codegraph_search",
			"codegraph_explore",
			"codegraph_node",
			"codegraph_files",
			"codegraph_status",
			"memory_search",
			"memory_file_context",
			"memory_lesson_search",
			"batch_read",
			"flow",
			"subagent",
			"ask_user",
		],
		executionTools: [
			"read",
			"bash",
			"grep",
			"find",
			"ls",
			"edit",
			"write",
			"codegraph_search",
			"codegraph_explore",
			"codegraph_node",
			"batch_read",
			"flow",
			"subagent",
			"ask_user",
		],
		safeBashPatterns: [
			"^\\s*(pwd|ls|cat|head|tail|grep|rg|find|fd|wc|sort|uniq|diff|file|stat|du|df|tree|which|type|env|printenv|uname|whoami|id|date)\\b",
			"^\\s*git\\s+(status|log|diff|show|branch|remote|config\\s+--get)\\b",
			"^\\s*npm\\s+(list|ls|view|info|outdated|audit)\\b",
		],
		blockedBashPatterns: [
			"\\brm\\b",
			"\\bsudo\\b",
			"\\bchmod\\b",
			"\\bchown\\b",
			"\\bgit\\s+(push|commit|add|reset|checkout|merge|rebase|pull)\\b",
			"(^|[^<])>(?!>)",
			">>",
		],
	},
	verification: {
		defaultCommands: ["git diff --check"],
		maxSeconds: 120,
	},
};

const MUTATING_TOOL_NAMES = new Set(["edit", "write"]);
const EXTERNAL_WRITE_TOOL_PREFIXES = [
	"mcp_slack_slack_send_message",
	"mcp_slack_slack_schedule_message",
	"mcp_slack_slack_add_reaction",
	"mcp_slack_slack_create_canvas",
	"mcp_slack_slack_update_canvas",
];

function mergeConfig(base: LoopConfig, raw: unknown): LoopConfig {
	if (!raw || typeof raw !== "object") return base;
	const data = raw as Partial<LoopConfig>;
	return {
		...base,
		defaults: { ...base.defaults, ...(data.defaults ?? {}) },
		models: { ...base.models, ...(data.models ?? {}) },
		integrations: { ...base.integrations, ...(data.integrations ?? {}) },
		toolPolicies: { ...base.toolPolicies, ...(data.toolPolicies ?? {}) },
		verification: { ...base.verification, ...(data.verification ?? {}) },
	};
}

function readJson(path: string): unknown | undefined {
	if (!existsSync(path)) return undefined;
	return JSON.parse(readFileSync(path, "utf8"));
}

function loadLoopConfig(ctx: ExtensionContext): LoopConfig {
	let config = DEFAULT_CONFIG;
	try {
		const globalConfig = readJson(resolve(getAgentDir(), "loop.json"));
		config = mergeConfig(config, globalConfig);
	} catch (err) {
		ctx.ui.notify(`dual-loop: failed to load global loop.json: ${String(err)}`, "warning");
	}

	if (ctx.isProjectTrusted()) {
		try {
			const projectConfig = readJson(resolve(ctx.cwd, CONFIG_DIR_NAME, "loop.json"));
			config = mergeConfig(config, projectConfig);
		} catch (err) {
			ctx.ui.notify(`dual-loop: failed to load project .${CONFIG_DIR_NAME}/loop.json: ${String(err)}`, "warning");
		}
	}
	return config;
}

function isAssistantMessage(m: AgentMessage): m is AssistantMessage {
	return m.role === "assistant" && Array.isArray(m.content);
}

function textFromAssistant(message: AssistantMessage | undefined): string {
	if (!message) return "";
	return message.content
		.filter((block): block is TextContent => block.type === "text")
		.map((block) => block.text)
		.join("\n");
}

function extractLastAssistantText(messages: AgentMessage[]): string {
	const last = [...messages].reverse().find(isAssistantMessage);
	return textFromAssistant(last);
}

function unique(values: string[]): string[] {
	return [...new Set(values.filter(Boolean))];
}

function compilePatterns(patterns: string[]): RegExp[] {
	return patterns.flatMap((pattern) => {
		try {
			return [new RegExp(pattern, "i")];
		} catch {
			return [];
		}
	});
}

function isSafeReadOnlyBash(command: string, config: LoopConfig): boolean {
	const blocked = compilePatterns(config.toolPolicies.blockedBashPatterns).some((p) => p.test(command));
	const safe = compilePatterns(config.toolPolicies.safeBashPatterns).some((p) => p.test(command));
	return !blocked && safe;
}

function isBlockedBash(command: string, config: LoopConfig): boolean {
	return compilePatterns(config.toolPolicies.blockedBashPatterns).some((p) => p.test(command));
}

function detectIntegrations(pi: ExtensionAPI): IntegrationSnapshot {
	const commands = new Set(pi.getCommands().map((command) => command.name));
	const tools = new Set(pi.getAllTools().map((tool) => tool.name));
	return {
		planMode: commands.has("plan"),
		subagent: tools.has("subagent"),
		flow: tools.has("flow"),
		codegraph: tools.has("codegraph_explore") || tools.has("codegraph_search"),
		agentmemory: tools.has("memory_search"),
		evidenceLedger: tools.has("evidence_add"),
		verifyOnEdit: tools.has("verify_on_edit") || tools.has("verify_edit") || commands.has("verify-on-edit"),
	};
}

function availableTools(pi: ExtensionAPI, wanted: string[]): string[] {
	const all = new Set(pi.getAllTools().map((tool) => tool.name));
	return wanted.filter((name) => all.has(name));
}

function makeId(): string {
	return `loop-${new Date().toISOString().replace(/[:.]/g, "-")}`;
}

function normalizePaths(paths: string[] | undefined, cwd: string): string[] {
	const source = paths && paths.length > 0 ? paths : ["."];
	return source.map((p) => resolve(cwd, p));
}

function pathAllowed(pathValue: string | undefined, contract: LoopContract, cwd: string): boolean {
	if (!pathValue) return true;
	const target = resolve(cwd, pathValue);
	const allowed = normalizePaths(contract.allowedPaths, cwd);
	const denied = normalizePaths(contract.deniedPaths, cwd);
	if (denied.some((p) => target === p || target.startsWith(`${p}/`))) return false;
	return allowed.some((p) => target === p || target.startsWith(`${p}/`));
}

function parseRoute(text: string): LoopRoute | "unknown" {
	const normalized = text.toLowerCase();
	const direct = normalized.match(/recommended_route:\s*(stop|tactical_retry|strategic_replan|ask_user|halt)/i);
	if (direct) return direct[1] as LoopRoute;
	const route = normalized.match(/route:\s*(stop|tactical_retry|strategic_replan|ask_user|halt)/i);
	if (route) return route[1] as LoopRoute;
	for (const candidate of ["tactical_retry", "strategic_replan", "ask_user", "halt", "stop"] as const) {
		if (normalized.includes(candidate)) return candidate;
	}
	return "unknown";
}

function planningDelegationAllowed(toolName: string, input: Record<string, unknown>): boolean {
	if (toolName === "flow") {
		const allowed = new Set(["trace", "scout", "audit", "ideas"]);
		const tasks = Array.isArray(input.flow) ? input.flow : [];
		return tasks.length > 0 && tasks.every((task) => {
			const type = typeof task === "object" && task ? String((task as { type?: unknown }).type ?? "") : "";
			return allowed.has(type);
		});
	}

	if (toolName === "subagent") {
		const allowed = new Set(["scout", "audit", "reviewer"]);
		const agents: string[] = [];
		if (typeof input.agent === "string") agents.push(input.agent);
		if (Array.isArray(input.tasks)) {
			for (const task of input.tasks) {
				if (typeof task === "object" && task && typeof (task as { agent?: unknown }).agent === "string") {
					agents.push((task as { agent: string }).agent);
				}
			}
		}
		if (Array.isArray(input.chain)) {
			for (const task of input.chain) {
				if (typeof task === "object" && task && typeof (task as { agent?: unknown }).agent === "string") {
					agents.push((task as { agent: string }).agent);
				}
			}
		}
		return agents.length > 0 && agents.every((agent) => allowed.has(agent));
	}

	return true;
}

function buildContractFromDraft(state: LoopState, text: string): LoopContract {
	return {
		id: state.id,
		goal: state.goal,
		text,
		allowedPaths: ["."],
		deniedPaths: [".git", "node_modules"],
		allowedTools: [],
		allowedSideEffects: ["read", "edit", "test"],
		verificationCommands: state.config.verification.defaultCommands,
		requireHumanFinalApproval: state.config.defaults.requireHumanFinalApproval,
	};
}

function statusLines(state: LoopState | undefined): string[] {
	if (!state || state.phase === "idle") return ["dual-loop: idle"];
	return [
		`dual-loop: ${state.phase}`,
		`goal: ${state.goal}`,
		`outer: ${state.outerIterations}/${state.config.defaults.maxOuterIterations}, inner: ${state.innerIterations}/${state.config.defaults.maxInnerIterationsPerOuter}`,
		`integrations: plan-mode=${state.integrations.planMode ? "yes" : "no"}, subagent=${state.integrations.subagent ? "yes" : "no"}, flow=${state.integrations.flow ? "yes" : "no"}, codegraph=${state.integrations.codegraph ? "yes" : "no"}, memory=${state.integrations.agentmemory ? "yes" : "no"}`,
		state.lastRoute ? `last route: ${state.lastRoute}` : "last route: none",
	];
}

export default function dualLoopModeExtension(pi: ExtensionAPI) {
	let state: LoopState | undefined;

	function persist(): void {
		if (!state) return;
		const { runtime: _runtime, ...persisted } = state;
		pi.appendEntry("dual-loop", persisted);
	}

	function updateStatus(ctx: ExtensionContext): void {
		if (!state || ["idle", "complete", "halted", "cancelled"].includes(state.phase)) {
			ctx.ui.setStatus("dual-loop", undefined);
			ctx.ui.setWidget("dual-loop", undefined);
			return;
		}
		ctx.ui.setStatus("dual-loop", ctx.ui.theme.fg("accent", `loop:${state.phase}`));
		ctx.ui.setWidget("dual-loop", statusLines(state));
	}

	async function applyModel(role: LoopRole, ctx: ExtensionContext): Promise<void> {
		if (!state) return;
		const binding = state.config.models[role];
		if (!binding) return;
		if (binding.provider && binding.id) {
			const model = ctx.modelRegistry.find(binding.provider, binding.id);
			if (!model) {
				ctx.ui.notify(`dual-loop: model not found for ${role}: ${binding.provider}/${binding.id}`, "warning");
			} else {
				const ok = await pi.setModel(model);
				if (!ok) ctx.ui.notify(`dual-loop: no API key for ${binding.provider}/${binding.id}`, "warning");
			}
		}
		if (binding.thinking) pi.setThinkingLevel(binding.thinking);
	}

	async function restoreRuntime(ctx: ExtensionContext): Promise<void> {
		const runtime = state?.runtime;
		if (!runtime) return;
		pi.events.emit("plan-mode:set", { enabled: false, ctx, silent: true });
		pi.setActiveTools(runtime.previousTools);
		if (runtime.previousModel) await pi.setModel(runtime.previousModel as never);
		pi.setThinkingLevel(runtime.previousThinking);
	}

	function setPlanningTools(ctx: ExtensionContext): void {
		if (!state) return;
		let usedPlanMode = false;
		pi.events.emit("plan-mode:set", {
			enabled: true,
			ctx,
			silent: true,
			policyOnly: true,
			respond: () => {
				usedPlanMode = true;
			},
		});
		const readOnly = availableTools(pi, state.config.toolPolicies.planningTools);
		if (readOnly.length > 0) pi.setActiveTools(readOnly);
		if (!usedPlanMode && state.integrations.planMode) {
			ctx.ui.notify("dual-loop: plan-mode command detected but event API did not respond; using built-in read-only fallback", "warning");
		}
	}

	function setExecutionTools(): void {
		if (!state) return;
		pi.events.emit("plan-mode:set", { enabled: false, silent: true });
		const contractTools = state.contract?.allowedTools ?? [];
		const configured = contractTools.length > 0 ? contractTools : state.config.toolPolicies.executionTools;
		const tools = availableTools(pi, configured);
		pi.setActiveTools(tools.length > 0 ? tools : state.runtime?.previousTools ?? pi.getActiveTools());
	}

	async function finish(ctx: ExtensionContext, phase: "complete" | "halted" | "cancelled", message: string): Promise<void> {
		if (!state) return;
		state.phase = phase;
		state.pendingApproval = undefined;
		await restoreRuntime(ctx);
		updateStatus(ctx);
		persist();
		ctx.ui.notify(message, phase === "complete" ? "info" : "warning");
	}

	function activeContractText(): string {
		return state?.contract?.text || state?.contractDraft || "(no contract text captured)";
	}

	function buildContractPrompt(goal: string, config: LoopConfig, integrations: IntegrationSnapshot): string {
		return `Start user-invoked H9 dual-loop mode for this goal:\n\n${goal}\n\nYou are the OUTER LOOP. Draft a Loop Contract only; do not execute the task yet.\n\nInclude:\n- goal and non-goals\n- acceptance criteria\n- caps: max outer iterations ${config.defaults.maxOuterIterations}, max inner attempts per outer iteration ${config.defaults.maxInnerIterationsPerOuter}, max minutes ${config.defaults.maxMinutes}\n- allowed paths/tools/side effects\n- verification commands/evidence requirements\n- model roles for outer/inner/critic/summarizer if useful\n- escalation triggers\n\nAvailable integrations detected:\n- plan-mode: ${integrations.planMode}\n- subagent: ${integrations.subagent}\n- flow: ${integrations.flow}\n- CodeGraph: ${integrations.codegraph}\n- agentmemory: ${integrations.agentmemory}\n- evidence ledger: ${integrations.evidenceLedger}\n- verify-on-edit: ${integrations.verifyOnEdit}\n\nEnd with exactly:\nLOOP_CONTRACT_READY`;
	}

	function buildInnerPrompt(): string {
		if (!state) return "";
		state.innerIterations += 1;
		return `Execute one bounded INNER LOOP attempt for the approved Loop Contract.\n\nGoal:\n${state.goal}\n\nApproved contract:\n${activeContractText()}\n\nRules:\n- Stay inside the approved scope.\n- Prefer existing integrations: subagent/flow for delegated detail-heavy work, CodeGraph for code understanding, agentmemory only when useful.\n- Do not increase caps, widen scope, or perform external writes. Ask instead.\n- Run or request the approved verification where applicable: ${state.contract?.verificationCommands.join(", ") || "none"}.\n\nEnd with this structured footer:\nLoopRunCard:\n  result: success | partial | failed | blocked\n  changed_files:\n    - path or none\n  evidence:\n    - id_or_path: observation\n  verification:\n    - command: status, summary\n  blockers:\n    - item or none\n  recommended_route: stop | tactical_retry | strategic_replan | ask_user | halt`;
	}

	function buildReviewPrompt(runCard: string): string {
		if (!state) return "";
		return `Review the INNER LOOP run card as the OUTER LOOP. Decide the next route, using only evidence in the run card and the approved contract.\n\nApproved contract:\n${activeContractText()}\n\nRun card:\n${runCard}\n\nRoute options:\n- stop: all acceptance criteria have evidence or passing verification\n- tactical_retry: same plan is valid, but execution/verification needs another bounded attempt\n- strategic_replan: assumptions or plan are wrong\n- ask_user: authority, scope, missing info, or external side effect requires the operator\n- halt: caps/safety/no-progress condition reached\n\nEnd with this structured footer:\nLoopRoute:\n  route: stop | tactical_retry | strategic_replan | ask_user | halt\n  reason: ...\n  evidence: [...]\n  next_inner_brief: ...\n  contract_changes_requested: ...`;
	}

	function phaseInstructions(): string | undefined {
		if (!state || ["idle", "complete", "halted", "cancelled"].includes(state.phase)) return undefined;
		const remainingMinutes = Math.max(0, state.config.defaults.maxMinutes - Math.round((Date.now() - state.startedAt) / 60000));
		return `[DUAL-LOOP MODE ACTIVE]\nPhase: ${state.phase}\nGoal: ${state.goal}\nRemaining caps: outer ${state.outerIterations}/${state.config.defaults.maxOuterIterations}, inner ${state.innerIterations}/${state.config.defaults.maxInnerIterationsPerOuter}, approx minutes left ${remainingMinutes}\n\nAuthority rules:\n- Contract and route changes require explicit user approval.\n- Do not perform external writes, destructive commands, git push/commit, infrastructure actions, or harness/config changes without explicit approval.\n- Use existing integrations instead of recreating them.\n- Completion requires verification/evidence, not self-assessment.\n\nIf in contract_draft or outer_review, do not mutate files. If in inner_execute, stay within the approved contract.`;
	}

	async function approveAndExecute(ctx: ExtensionContext, contractText: string): Promise<void> {
		if (!state) return;
		state.contract = buildContractFromDraft(state, contractText);
		state.contract.allowedTools = availableTools(pi, state.config.toolPolicies.executionTools);
		state.contractDraft = contractText;
		state.phase = "inner_execute";
		state.outerIterations = Math.max(1, state.outerIterations);
		state.pendingApproval = undefined;
		setExecutionTools();
		await applyModel("inner", ctx);
		updateStatus(ctx);
		persist();
		pi.sendMessage(
			{ customType: "dual-loop-execute", content: buildInnerPrompt(), display: true },
			{ triggerTurn: true, deliverAs: "followUp" },
		);
	}

	async function handleContractApproval(eventMessages: AgentMessage[], ctx: ExtensionContext): Promise<void> {
		if (!state) return;
		const draft = extractLastAssistantText(eventMessages) || state.contractDraft || "";
		state.contractDraft = draft;
		state.phase = "awaiting_contract_approval";
		state.pendingApproval = "contract";
		persist();
		updateStatus(ctx);

		if (!ctx.hasUI) {
			pi.sendMessage(
				{ customType: "dual-loop-approval", content: "Dual-loop contract is awaiting approval. Run `/loop-approve` to execute or `/loop-stop` to cancel.", display: true },
				{ triggerTurn: false },
			);
			return;
		}

		const choice = await ctx.ui.select("Dual-loop contract ready", [
			"Approve and execute",
			"Edit contract then execute",
			"Refine contract",
			"Cancel loop",
		]);
		if (choice === "Approve and execute") {
			await approveAndExecute(ctx, draft);
		} else if (choice === "Edit contract then execute") {
			const edited = await ctx.ui.editor("Edit Loop Contract", draft);
			if (edited?.trim()) await approveAndExecute(ctx, edited.trim());
		} else if (choice === "Refine contract") {
			const refinement = await ctx.ui.editor("What should change in the contract?", "");
			state.phase = "contract_draft";
			state.pendingApproval = undefined;
			setPlanningTools(ctx);
			await applyModel("outer", ctx);
			persist();
			if (refinement?.trim()) pi.sendUserMessage(`Refine the Loop Contract with this operator feedback:\n\n${refinement.trim()}`);
		} else {
			await finish(ctx, "cancelled", "dual-loop: cancelled before execution");
		}
	}

	async function handleOuterRoute(eventMessages: AgentMessage[], ctx: ExtensionContext): Promise<void> {
		if (!state) return;
		const text = extractLastAssistantText(eventMessages);
		const route = parseRoute(text);
		state.lastRoute = route;
		state.routeHistory.push({ at: Date.now(), phase: state.phase, route, reason: text.slice(0, 500) });
		persist();

		if (route === "stop") {
			if (state.contract?.requireHumanFinalApproval && ctx.hasUI) {
				const ok = await ctx.ui.confirm("Dual-loop route is stop", "Accept final completion and restore normal tools/model?");
				if (!ok) {
					state.phase = "awaiting_route_approval";
					state.pendingApproval = "final stop";
					persist();
					return;
				}
			}
			await finish(ctx, "complete", "dual-loop: complete");
			return;
		}

		if (route === "tactical_retry") {
			if (state.innerIterations >= state.config.defaults.maxInnerIterationsPerOuter) {
				await finish(ctx, "halted", "dual-loop: halted at inner iteration cap");
				return;
			}
			if (!ctx.hasUI) {
				state.phase = "awaiting_route_approval";
				state.pendingApproval = "tactical_retry";
				persist();
				pi.sendMessage({ customType: "dual-loop-pending", content: "Dual-loop tactical retry awaits approval. Run `/loop-approve` or `/loop-stop`.", display: true }, { triggerTurn: false });
				return;
			}
			const ok = await ctx.ui.confirm("Dual-loop tactical retry", "Run another bounded inner-loop attempt?");
			if (!ok) {
				await finish(ctx, "halted", "dual-loop: halted by operator");
				return;
			}
			state.phase = "inner_execute";
			setExecutionTools();
			await applyModel("inner", ctx);
			updateStatus(ctx);
			persist();
			pi.sendMessage(
				{ customType: "dual-loop-retry", content: buildInnerPrompt(), display: true },
				{ triggerTurn: true, deliverAs: "followUp" },
			);
			return;
		}

		if (route === "strategic_replan") {
			if (state.outerIterations >= state.config.defaults.maxOuterIterations) {
				await finish(ctx, "halted", "dual-loop: halted at outer iteration cap");
				return;
			}
			if (!ctx.hasUI) {
				state.phase = "awaiting_route_approval";
				state.pendingApproval = "strategic_replan";
				persist();
				pi.sendMessage({ customType: "dual-loop-pending", content: "Dual-loop strategic replan awaits approval. Run `/loop-approve` or `/loop-stop`.", display: true }, { triggerTurn: false });
				return;
			}
			const ok = await ctx.ui.confirm("Dual-loop strategic replan", "Return to outer-loop contract/plan revision?");
			if (!ok) {
				await finish(ctx, "halted", "dual-loop: halted by operator");
				return;
			}
			state.outerIterations += 1;
			state.innerIterations = 0;
			state.phase = "contract_draft";
			setPlanningTools(ctx);
			await applyModel("outer", ctx);
			updateStatus(ctx);
			persist();
			pi.sendMessage(
				{ customType: "dual-loop-replan", content: `Revise the Loop Contract/plan based on this route decision:\n\n${text}\n\nEnd with LOOP_CONTRACT_READY.`, display: true },
				{ triggerTurn: true, deliverAs: "followUp" },
			);
			return;
		}

		state.phase = "awaiting_route_approval";
		state.pendingApproval = route === "unknown" ? "unknown route" : route;
		updateStatus(ctx);
		persist();
		pi.sendMessage(
			{ customType: "dual-loop-pending", content: `Dual-loop needs operator input. Route: ${route}. Use /loop-status, /loop-approve, or /loop-stop.`, display: true },
			{ triggerTurn: false },
		);
	}

	async function approveTacticalRetry(ctx: ExtensionContext): Promise<void> {
		if (!state) return;
		if (state.innerIterations >= state.config.defaults.maxInnerIterationsPerOuter) {
			await finish(ctx, "halted", "dual-loop: halted at inner iteration cap");
			return;
		}
		state.phase = "inner_execute";
		state.pendingApproval = undefined;
		setExecutionTools();
		await applyModel("inner", ctx);
		updateStatus(ctx);
		persist();
		pi.sendMessage({ customType: "dual-loop-retry", content: buildInnerPrompt(), display: true }, { triggerTurn: true, deliverAs: "followUp" });
	}

	async function approveStrategicReplan(ctx: ExtensionContext): Promise<void> {
		if (!state) return;
		if (state.outerIterations >= state.config.defaults.maxOuterIterations) {
			await finish(ctx, "halted", "dual-loop: halted at outer iteration cap");
			return;
		}
		state.outerIterations += 1;
		state.innerIterations = 0;
		state.phase = "contract_draft";
		state.pendingApproval = undefined;
		setPlanningTools(ctx);
		await applyModel("outer", ctx);
		updateStatus(ctx);
		persist();
		pi.sendMessage(
			{ customType: "dual-loop-replan", content: `Revise the Loop Contract/plan based on the last route decision.\n\nLast run card:\n${state.lastRunCard ?? "(none)"}\n\nEnd with LOOP_CONTRACT_READY.`, display: true },
			{ triggerTurn: true, deliverAs: "followUp" },
		);
	}

	pi.registerCommand("loop", {
		description: "Start user-invoked dual-loop mode: /loop <goal>",
		handler: async (args, ctx) => {
			const goal = args.trim();
			if (!goal) {
				ctx.ui.notify("Usage: /loop <goal>", "warning");
				return;
			}
			if (state && !["idle", "complete", "halted", "cancelled"].includes(state.phase)) {
				if (!ctx.hasUI || !(await ctx.ui.confirm("Replace active dual-loop run?", state.goal))) return;
				await restoreRuntime(ctx);
			}

			const config = loadLoopConfig(ctx);
			const integrations = detectIntegrations(pi);
			state = {
				id: makeId(),
				phase: "contract_draft",
				goal,
				startedAt: Date.now(),
				outerIterations: 1,
				innerIterations: 0,
				routeHistory: [],
				integrations,
				config,
				runtime: {
					previousTools: pi.getActiveTools(),
					previousModel: ctx.model,
					previousThinking: pi.getThinkingLevel(),
				},
			};
			setPlanningTools(ctx);
			await applyModel("outer", ctx);
			updateStatus(ctx);
			persist();
			pi.sendUserMessage(buildContractPrompt(goal, config, integrations));
		},
	});

	pi.registerCommand("loop-status", {
		description: "Show current dual-loop contract, phase, caps, and integrations",
		handler: async (_args, ctx) => {
			ctx.ui.notify(statusLines(state).join("\n"), "info");
		},
	});

	pi.registerCommand("loop-stop", {
		description: "Stop dual-loop mode and restore previous tools/model",
		handler: async (_args, ctx) => {
			if (!state || ["idle", "complete", "halted", "cancelled"].includes(state.phase)) {
				ctx.ui.notify("dual-loop: no active run", "info");
				return;
			}
			await finish(ctx, "cancelled", "dual-loop: stopped");
		},
	});

	pi.registerCommand("loop-approve", {
		description: "Approve the current pending dual-loop contract or route",
		handler: async (_args, ctx) => {
			if (!state) {
				ctx.ui.notify("dual-loop: no active run", "warning");
				return;
			}
			if (state.phase === "awaiting_contract_approval") {
				await approveAndExecute(ctx, state.contractDraft || "Approved contract was not captured; proceed under default contract.");
				return;
			}
			if (state.phase === "awaiting_route_approval" && state.lastRoute === "stop") {
				await finish(ctx, "complete", "dual-loop: complete");
				return;
			}
			if (state.phase === "awaiting_route_approval" && state.lastRoute === "tactical_retry") {
				await approveTacticalRetry(ctx);
				return;
			}
			if (state.phase === "awaiting_route_approval" && state.lastRoute === "strategic_replan") {
				await approveStrategicReplan(ctx);
				return;
			}
			ctx.ui.notify(`dual-loop: nothing approvable in phase ${state.phase}`, "warning");
		},
	});

	pi.on("before_agent_start", async (_event, _ctx) => {
		const instructions = phaseInstructions();
		if (!instructions) return undefined;
		return {
			message: {
				customType: "dual-loop-context",
				content: instructions,
				display: false,
			},
		};
	});

	pi.on("context", async (event) => {
		if (state && !["idle", "complete", "halted", "cancelled"].includes(state.phase)) return undefined;
		return {
			messages: event.messages.filter((m) => (m as AgentMessage & { customType?: string }).customType !== "dual-loop-context"),
		};
	});

	pi.on("tool_call", async (event, ctx) => {
		if (!state || ["idle", "complete", "halted", "cancelled"].includes(state.phase)) return undefined;
		const toolName = event.toolName;
		const input = event.input as Record<string, unknown>;

		const planningPhase = state.phase === "contract_draft" || state.phase === "awaiting_contract_approval" || state.phase === "outer_review";
		if (planningPhase && MUTATING_TOOL_NAMES.has(toolName)) {
			return { block: true, reason: `dual-loop ${state.phase}: ${toolName} is blocked until the Loop Contract is approved` };
		}

		if (planningPhase && !planningDelegationAllowed(toolName, input)) {
			return { block: true, reason: `dual-loop ${state.phase}: ${toolName} is limited to read-only scout/audit/trace/ideas delegation before contract approval` };
		}

		if (toolName === "bash") {
			const command = String(input.command ?? input.c ?? "");
			if (planningPhase && !isSafeReadOnlyBash(command, state.config)) {
				return { block: true, reason: `dual-loop ${state.phase}: bash command is not read-only allowlisted: ${command}` };
			}
			if (!planningPhase && isBlockedBash(command, state.config)) {
				if (!ctx.hasUI) return { block: true, reason: `dual-loop: risky bash blocked without UI approval: ${command}` };
				const ok = await ctx.ui.confirm("Dual-loop risky bash", `Allow this command?\n\n${command}`);
				if (!ok) return { block: true, reason: "dual-loop: risky bash blocked by operator" };
			}
		}

		if (MUTATING_TOOL_NAMES.has(toolName)) {
			const pathValue = String(input.path ?? input.p ?? "");
			if (state.contract && !pathAllowed(pathValue, state.contract, ctx.cwd)) {
				return { block: true, reason: `dual-loop: ${pathValue} is outside approved contract paths` };
			}
		}

		if (EXTERNAL_WRITE_TOOL_PREFIXES.some((prefix) => toolName.startsWith(prefix))) {
			const allowed = state.contract?.allowedSideEffects.includes("external-write") ?? false;
			if (!allowed) return { block: true, reason: `dual-loop: external write tool ${toolName} is outside the approved contract` };
			if (!ctx.hasUI) return { block: true, reason: `dual-loop: external write ${toolName} blocked without UI approval` };
			const ok = await ctx.ui.confirm("Dual-loop external write", `Allow ${toolName}?`);
			if (!ok) return { block: true, reason: "dual-loop: external write blocked by operator" };
		}

		return undefined;
	});

	pi.on("agent_end", async (event, ctx) => {
		if (!state) return;
		if (state.phase === "contract_draft") {
			await handleContractApproval(event.messages as AgentMessage[], ctx);
			return;
		}
		if (state.phase === "inner_execute") {
			state.lastRunCard = extractLastAssistantText(event.messages as AgentMessage[]);
			state.phase = "outer_review";
			setPlanningTools(ctx);
			await applyModel("outer", ctx);
			updateStatus(ctx);
			persist();
			pi.sendMessage(
				{ customType: "dual-loop-review", content: buildReviewPrompt(state.lastRunCard), display: true },
				{ triggerTurn: true, deliverAs: "followUp" },
			);
			return;
		}
		if (state.phase === "outer_review") {
			await handleOuterRoute(event.messages as AgentMessage[], ctx);
		}
	});

	pi.on("session_start", async (_event, ctx) => {
		const entries = ctx.sessionManager.getEntries();
		const last = entries
			.filter((e: { type: string; customType?: string }) => e.type === "custom" && e.customType === "dual-loop")
			.pop() as { data?: Omit<LoopState, "runtime"> } | undefined;
		if (last?.data && !["complete", "halted", "cancelled"].includes(last.data.phase)) {
			state = {
				...last.data,
				runtime: {
					previousTools: pi.getActiveTools(),
					previousModel: ctx.model,
					previousThinking: pi.getThinkingLevel(),
				},
			};
			updateStatus(ctx);
		}
	});

	pi.on("session_shutdown", async (_event, ctx) => {
		if (state && !["idle", "complete", "halted", "cancelled"].includes(state.phase)) {
			await restoreRuntime(ctx);
		}
	});
}
