import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentDir, truncateHead } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { resolve } from "node:path";
import { readFile, stat } from "node:fs/promises";
import {
	GrafanaInputError, MAX_ALERT_LIMIT, MAX_ALERT_LABELS, MAX_ALERT_QUERY, MAX_DATAPOINTS, MAX_DATASOURCE_PROBES,
	MAX_INTERVAL_MS, MAX_QUERIES, alertCoverageComplete, filterAlertRules, isExpressionDatasource, isPlainObject, normalizeAlertRules,
	prepareQueries, summarizeQueryResults, type AlertRule, type JsonObject,
} from "./core.ts";

const GRAFANA_URL = "https://grafana.nebius.dev";
const GRAFANA_ORG_ID = "1";
const TOKEN_FILE = "grafana-mcp-token";
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_TOKEN_BYTES = 16 * 1024;
const MAX_REQUEST_BYTES = 256 * 1024;
const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_OUTPUT_BYTES = 48 * 1024;
const MAX_OUTPUT_LINES = 800;

type GrafanaPath = "/api/datasources" | "/api/ds/query" | "/api/v1/provisioning/alert-rules" | `/api/datasources/proxy/uid/${string}/api/v1/rules` | `/api/datasources/proxy/uid/${string}/loki/api/v1/rules`;

class GrafanaRequestError extends Error {
	readonly status?: number;
	constructor(message: string, status?: number) { super(message); this.name = "GrafanaRequestError"; this.status = status; }
}

function asObject(value: unknown, label: string): JsonObject {
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new GrafanaRequestError(`Grafana returned invalid ${label}`);
	return value as JsonObject;
}

function redactText(value: string): string {
	return value.replace(/Bearer\s+[^\s,;]+/gi, "Bearer [redacted]").replace(/((?:authorization|api[_-]?key|password|secret|token)\s*[:=]\s*)[^\s,;}]+/gi, "$1[redacted]");
}

function safeForOutput(value: unknown): unknown {
	if (typeof value === "string") return redactText(value);
	if (Array.isArray(value)) return value.map(safeForOutput);
	if (!value || typeof value !== "object") return value;
	const output: JsonObject = {};
	for (const [key, child] of Object.entries(value as JsonObject)) {
		if (/(?:authorization|api[_-]?key|password|secret|token|credential|secure(?:json)?data)/i.test(key)) output[key] = "[redacted]";
		else output[key] = safeForOutput(child);
	}
	return output;
}

async function readToken(): Promise<string> {
	const configured = process.env.GRAFANA_SERVICE_ACCOUNT_TOKEN_FILE?.trim();
	const path = configured ? resolve(configured) : resolve(getAgentDir(), TOKEN_FILE);
	const metadata = await stat(path);
	if (metadata.size > MAX_TOKEN_BYTES) throw new GrafanaRequestError("Grafana token file is too large");
	const token = (await readFile(path, "utf8")).trim();
	if (!token) throw new GrafanaRequestError("Grafana service account token is empty");
	return token;
}

async function readBoundedBody(response: Response, signal: AbortSignal): Promise<{ text: string; bytes: number; exceeded: boolean }> {
	if (!response.body) return { text: "", bytes: 0, exceeded: false };
	const reader = response.body.getReader(); const decoder = new TextDecoder(); const chunks: Uint8Array[] = []; let bytes = 0;
	try {
		while (true) {
			if (signal.aborted) throw new GrafanaRequestError("Grafana request aborted");
			const { done, value } = await reader.read(); if (done) break;
			bytes += value.byteLength;
			if (bytes > MAX_RESPONSE_BYTES) { await reader.cancel(); return { text: "", bytes, exceeded: true }; }
			chunks.push(value);
		}
	} finally { reader.releaseLock(); }
	const merged = new Uint8Array(bytes); let offset = 0;
	for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
	return { text: decoder.decode(merged), bytes, exceeded: false };
}

async function grafanaRequest(path: GrafanaPath, method: "GET" | "POST", body: unknown, parentSignal?: AbortSignal): Promise<{ data: unknown; bytes: number }> {
	const token = await readToken(); const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
	const abortParent = () => controller.abort(); parentSignal?.addEventListener("abort", abortParent, { once: true });
	try {
		const serialized = body === undefined ? undefined : JSON.stringify(body);
		if (serialized && Buffer.byteLength(serialized, "utf8") > MAX_REQUEST_BYTES) throw new GrafanaRequestError("Grafana request is too large");
		let response: Response;
		try {
			response = await fetch(`${GRAFANA_URL}${path}`, { method, headers: { Accept: "application/json", "Content-Type": "application/json", "X-Grafana-Org-Id": GRAFANA_ORG_ID, Authorization: `Bearer ${token}` }, body: serialized, signal: controller.signal });
		} catch (error) {
			if (controller.signal.aborted) throw new GrafanaRequestError(parentSignal?.aborted ? "Grafana request aborted" : "Grafana request timed out");
			throw new GrafanaRequestError(`Grafana request failed: ${error instanceof Error ? redactText(error.message) : "network error"}`);
		}
		const responseBody = await readBoundedBody(response, controller.signal);
		if (responseBody.exceeded) throw new GrafanaRequestError("Grafana response exceeded the 512KB safety limit", response.status);
		if (!response.ok) throw new GrafanaRequestError(`Grafana HTTP ${response.status}`, response.status);
		if (!responseBody.text) return { data: undefined, bytes: 0 };
		try { return { data: JSON.parse(responseBody.text), bytes: responseBody.bytes }; } catch { throw new GrafanaRequestError("Grafana returned invalid JSON", response.status); }
	} finally { clearTimeout(timeout); parentSignal?.removeEventListener("abort", abortParent); }
}

function failureContent(operation: string, error: unknown) {
	const message = error instanceof Error ? redactText(error.message) : "unknown Grafana error";
	return { isError: true, content: [{ type: "text", text: `${operation} could not be verified: ${message}` }], details: { complete: false, verification: "unverified", error: message } };
}

function outputJson(value: unknown): { text: string; truncated: boolean } {
	const encoded = JSON.stringify(safeForOutput(value));
	const truncation = truncateHead(encoded, { maxBytes: MAX_OUTPUT_BYTES, maxLines: MAX_OUTPUT_LINES });
	return { text: truncation.truncated ? `${truncation.content}\n[Output truncated; response body was bounded and not persisted.]` : truncation.content, truncated: truncation.truncated };
}

function compactQueryDetails(summary: ReturnType<typeof summarizeQueryResults>) {
	return { complete: summary.complete, verification: summary.verification, truncated: summary.truncated === true, results: summary.results.map(({ refId, state, error, frameCount, truncated }) => ({ refId, state, ...(error ? { error: redactText(error) } : {}), ...(frameCount !== undefined ? { frameCount } : {}), ...(truncated ? { truncated: true } : {}) })) };
}

function isDatasourceWithUid(value: unknown, uid: string): value is { uid: string; type: string } {
	return isPlainObject(value) && value.uid === uid && typeof value.type === "string" && value.type.length > 0;
}

function datasourceKind(type: string): "prometheus" | "loki" | undefined {
	const normalized = type.toLowerCase();
	if (normalized === "loki" || normalized.includes("loki")) return "loki";
	if (["prometheus", "mimir", "cortex", "victoriametrics", "victoriametrics-metrics-datasource"].includes(normalized) || normalized.includes("prometheus")) return "prometheus";
	return undefined;
}

function datasourceRulesPath(uid: string, kind: "prometheus" | "loki"): GrafanaPath {
	const encodedUid = encodeURIComponent(uid);
	return kind === "loki" ? `/api/datasources/proxy/uid/${encodedUid}/loki/api/v1/rules` : `/api/datasources/proxy/uid/${encodedUid}/api/v1/rules`;
}

function validRulePayload(value: unknown): boolean {
	if (Array.isArray(value)) return true;
	if (!isPlainObject(value)) return false;
	const data = isPlainObject(value.data) ? value.data : value;
	if (Array.isArray(data.groups)) return true;
	return Object.values(value).some((child) => isPlainObject(child) && Array.isArray(child.groups));
}

type Coverage = { status: "checked" | "failed" | "not-checked"; matchCount?: number; error?: string; skippedByCap?: boolean; sources?: Array<{ uid: string; type: string; status: "checked" | "failed" | "not-checked"; matchCount?: number; error?: string }> };

function searchMatches(rules: AlertRule[], options: { query?: string; folderUID?: string; ruleGroup?: string; labels?: Record<string, string>; limit: number }) {
	return filterAlertRules(rules, options);
}

const QueryModel = Type.Record(Type.String(), Type.Any());
const RuleLabels = Type.Optional(Type.Record(Type.String({ maxLength: 64 }), Type.String({ maxLength: 256 }), { maxProperties: MAX_ALERT_LABELS }));

export default function grafanaDatasourcesExtension(pi: ExtensionAPI) {
	pi.registerTool({
		name: "grafana_list_datasources", label: "Grafana List Datasources",
		description: "Read-only Grafana datasource metadata. Direct Pi extension call (not MCP); uses only GET /api/datasources against the configured server and never returns credentials.",
		promptSnippet: "List minimal read-only Grafana datasource metadata",
		parameters: Type.Object({}),
		async execute(_toolCallId, _params, signal) {
			try {
				const response = await grafanaRequest("/api/datasources", "GET", undefined, signal);
				if (!Array.isArray(response.data)) throw new GrafanaRequestError("Grafana returned invalid datasource metadata");
				const datasources = response.data.map((item) => { const source = asObject(item, "datasource metadata"); return { uid: typeof source.uid === "string" ? source.uid : undefined, name: typeof source.name === "string" ? source.name : undefined, type: typeof source.type === "string" ? source.type : undefined, isDefault: source.isDefault === true }; }).filter((item) => item.uid && item.name && item.type);
				const output = outputJson({ complete: true, verification: "verified", datasources });
				return { content: [{ type: "text", text: output.text }], details: { complete: true, verification: "verified", count: datasources.length, outputTruncated: output.truncated, responseBytes: response.bytes } };
			} catch (error) { return failureContent("Datasource metadata", error); }
		},
	});

	pi.registerTool({
		name: "grafana_query_datasource", label: "Grafana Query Datasource",
		description: `Direct Pi extension read-only Grafana datasource query (not MCP). POSTs only to fixed /api/ds/query; POST is semantically read-only. The extension resolves and forces datasource UID/type, rejects caller transport controls and expression datasources, and returns bounded frame fields/values. Query count <= ${MAX_QUERIES}; maxDataPoints <= ${MAX_DATAPOINTS}; intervalMs <= ${MAX_INTERVAL_MS}.`,
		promptSnippet: "Run a bounded direct Pi read-only Grafana plugin datasource query; POST is semantically read-only",
		promptGuidelines: ["This is a direct Pi extension call, not an MCP call. Use only for read-only observability; POST /api/ds/query never performs Grafana writes."],
		parameters: Type.Object({ datasourceUid: Type.String({ minLength: 1, maxLength: 128 }), from: Type.String({ minLength: 1, maxLength: 128 }), to: Type.String({ minLength: 1, maxLength: 128 }), queries: Type.Array(QueryModel, { minItems: 1, maxItems: MAX_QUERIES }) }),
		async execute(_toolCallId, params, signal) {
			let datasourceUid: string; let from: string; let to: string; let queries: JsonObject[];
			try { datasourceUid = params.datasourceUid; from = params.from; to = params.to; queries = prepareQueries(params.queries, datasourceUid, "placeholder"); } catch (error) { if (error instanceof GrafanaInputError) throw error; throw new GrafanaInputError("Invalid Grafana query input"); }
			if (from.trim().length === 0 || to.trim().length === 0) throw new GrafanaInputError("from and to must be non-empty");
			try {
				const metadataResponse = await grafanaRequest("/api/datasources", "GET", undefined, signal);
				if (!Array.isArray(metadataResponse.data)) throw new GrafanaRequestError("Grafana returned invalid datasource metadata");
				const source = metadataResponse.data.find((item) => isDatasourceWithUid(item, datasourceUid));
				if (!source) return failureContent("Datasource query", new GrafanaRequestError(`Datasource UID ${datasourceUid} was not found`));
				if (isExpressionDatasource(source.type)) throw new GrafanaInputError("expression datasources are not queryable");
				queries = prepareQueries(params.queries, datasourceUid, source.type);
				const refIds = queries.map((query) => String(query.refId));
				const queryResponse = await grafanaRequest("/api/ds/query", "POST", { from, to, queries }, signal);
				const summary = summarizeQueryResults(queryResponse.data, refIds);
				const output = outputJson(summary);
				return { isError: !summary.complete, content: [{ type: "text", text: output.text }], details: { ...compactQueryDetails(summary), outputTruncated: output.truncated, responseBytes: queryResponse.bytes } };
			} catch (error) { if (error instanceof GrafanaInputError) throw error; return failureContent("Datasource query", error); }
		},
	});

	pi.registerTool({
		name: "grafana_search_alert_rules", label: "Grafana Search Alert Rules",
		description: "Direct Pi extension read-only alert search (not MCP). Searches Grafana-managed rules and optionally datasource-managed Prometheus-compatible/Loki rules. GET-only; never returns credentials, datasource URLs, or unbounded rule data. Coverage and completeness are explicit; incomplete zero-match results do not establish absence.",
		promptSnippet: "Search bounded Grafana and datasource-managed alert rules with explicit coverage",
		parameters: Type.Object({ query: Type.Optional(Type.String({ maxLength: MAX_ALERT_QUERY })), folderUID: Type.Optional(Type.String({ maxLength: 128 })), ruleGroup: Type.Optional(Type.String({ maxLength: 256 })), labels: RuleLabels, scope: Type.Optional(StringEnum(["grafana", "datasource", "all"] as const)), datasourceUids: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 128 }), { maxItems: MAX_DATASOURCE_PROBES })), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_ALERT_LIMIT })) }),
		async execute(_toolCallId, params, signal) {
			const scope = params.scope ?? "all"; const limit = Math.min(params.limit ?? 50, MAX_ALERT_LIMIT);
			const options = { query: params.query?.trim() || undefined, folderUID: params.folderUID?.trim() || undefined, ruleGroup: params.ruleGroup?.trim() || undefined, labels: params.labels, limit };
			const coverage: { grafanaManaged: Coverage; datasourceManaged: Coverage } = { grafanaManaged: { status: "not-checked" }, datasourceManaged: { status: "not-checked" } };
			const allRules: AlertRule[] = [];
			if (scope === "grafana" || scope === "all") {
				try {
					const response = await grafanaRequest("/api/v1/provisioning/alert-rules", "GET", undefined, signal);
					if (!Array.isArray(response.data)) throw new GrafanaRequestError("Grafana returned invalid managed alert rules");
					const matches = searchMatches(normalizeAlertRules(response.data), options); allRules.push(...matches);
					coverage.grafanaManaged = { status: "checked", matchCount: matches.length };
				} catch (error) { coverage.grafanaManaged = { status: "failed", error: redactText(error instanceof Error ? error.message : "Grafana rule search failed") }; }
			}
			if (scope === "datasource" || scope === "all") {
				try {
					const metadata = await grafanaRequest("/api/datasources", "GET", undefined, signal);
					if (!Array.isArray(metadata.data)) throw new GrafanaRequestError("Grafana returned invalid datasource metadata");
					const eligible = metadata.data.flatMap((item) => {
						if (!isPlainObject(item) || typeof item.uid !== "string" || typeof item.type !== "string") return [];
						const kind = datasourceKind(item.type); return kind ? [{ uid: item.uid, type: item.type, kind }] : [];
					});
					const requested = params.datasourceUids;
					const selected = requested ? eligible.filter((source) => requested.includes(source.uid)) : eligible;
					const missing = requested?.filter((uid) => !eligible.some((source) => source.uid === uid)) ?? [];
					const sourceStatuses: NonNullable<Coverage["sources"]> = missing.map((uid) => ({ uid, type: "unknown", status: "failed", error: "requested datasource was not eligible or was not found" }));
					const cap = selected.length > MAX_DATASOURCE_PROBES; const toProbe = selected.slice(0, MAX_DATASOURCE_PROBES);
					if (cap) for (const source of selected.slice(MAX_DATASOURCE_PROBES)) sourceStatuses.push({ uid: source.uid, type: source.type, status: "not-checked", error: "probe cap reached" });
					for (const source of toProbe) {
						try {
							const response = await grafanaRequest(datasourceRulesPath(source.uid, source.kind), "GET", undefined, signal);
							if (!validRulePayload(response.data)) throw new GrafanaRequestError("Grafana returned invalid datasource alert rules");
							const matches = searchMatches(normalizeAlertRules(response.data, source), options); allRules.push(...matches);
							sourceStatuses.push({ uid: source.uid, type: source.type, status: "checked", matchCount: matches.length });
						} catch (error) { sourceStatuses.push({ uid: source.uid, type: source.type, status: "failed", error: redactText(error instanceof Error ? error.message : "datasource rule search failed") }); }
					}
					const failed = sourceStatuses.some((source) => source.status === "failed");
					coverage.datasourceManaged = { status: failed || cap ? "failed" : "checked", matchCount: sourceStatuses.reduce((sum, source) => sum + (source.matchCount ?? 0), 0), skippedByCap: cap, sources: sourceStatuses };
				} catch (error) { coverage.datasourceManaged = { status: "failed", error: redactText(error instanceof Error ? error.message : "datasource discovery failed") }; }
			}
			const matches = allRules.slice(0, limit); const complete = alertCoverageComplete(scope, coverage.grafanaManaged.status, coverage.datasourceManaged.status, coverage.datasourceManaged.skippedByCap === true);
			const failed = [coverage.grafanaManaged, coverage.datasourceManaged].some((item) => item.status === "failed");
			const result = { complete, verification: complete ? "verified" : failed ? "failed" : "unverified", coverage, matches, ...(complete || matches.length ? {} : { note: "No matches were returned, but incomplete coverage means absence is not established." }) };
			const output = outputJson(result);
			return { isError: !complete, content: [{ type: "text", text: output.text }], details: { complete, verification: result.verification, coverage, matchCount: matches.length, outputTruncated: output.truncated } };
		},
	});
}
