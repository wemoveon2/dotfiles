export const MAX_QUERIES = 8;
export const MAX_DATAPOINTS = 10_000;
export const MAX_INTERVAL_MS = 3_600_000;
export const MIN_INTERVAL_MS = 1_000;
export const DEFAULT_DATAPOINTS = 1_000;
export const DEFAULT_INTERVAL_MS = 15_000;

export const MAX_FRAME_COUNT = 8;
export const MAX_FRAME_FIELDS = 32;
export const MAX_FRAME_ROWS = 200;
export const MAX_FRAME_VALUES = 2_000;
export const MAX_VALUE_STRING = 256;
export const MAX_ALERT_LIMIT = 200;
export const MAX_ALERT_QUERY = 256;
export const MAX_ALERT_LABELS = 16;
export const MAX_DATASOURCE_PROBES = 12;
export const MAX_RULE_QUERY_MODELS = 8;
export const MAX_RULE_MAP_ENTRIES = 24;

export type JsonObject = Record<string, unknown>;

export type PreparedQuery = JsonObject & {
	datasource: { uid: string; type: string };
	refId: string;
	maxDataPoints: number;
	intervalMs: number;
};

export type NormalizedField = { name: string; type?: string; labels?: Record<string, string> };
export type NormalizedFrame = {
	fields: NormalizedField[];
	values: unknown[][];
	rowCount: number;
	valueCount: number;
	truncated?: boolean;
};

export type QueryRefSummary = {
	refId: string;
	state: "verified-data" | "verified-empty" | "failed" | "unverified";
	error?: string;
	frameCount?: number;
	frames?: NormalizedFrame[];
	truncated?: boolean;
};

export type QuerySummary = {
	complete: boolean;
	verification: "verified" | "failed" | "unverified";
	results: QueryRefSummary[];
	truncated?: boolean;
};

export class GrafanaInputError extends Error {
	readonly code = "invalid_input";
}

export function isPlainObject(value: unknown): value is JsonObject {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

export function isExpressionDatasource(type: unknown): boolean {
	return typeof type === "string" && (type.toLowerCase() === "__expr__" || type.toLowerCase() === "expression");
}

function validateString(value: unknown, field: string, maxLength: number): string {
	if (typeof value !== "string" || value.trim().length === 0 || value.length > maxLength) {
		throw new GrafanaInputError(`${field} must be a non-empty string of at most ${maxLength} characters`);
	}
	return value;
}

function boundedInteger(value: unknown, field: string, defaultValue: number, minimum: number, maximum: number): number {
	if (value === undefined) return defaultValue;
	if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || value < 1) {
		throw new GrafanaInputError(`${field} must be a positive integer`);
	}
	return Math.min(Math.max(value, minimum), maximum);
}

const FORBIDDEN_KEYS = new Set(["url", "path", "headers", "authorization", "proxy", "apikey", "api_key", "token", "password", "secret", "credential", "credentials", "securejsondata", "securejsonfields"]);

function rejectCallerTransportFields(value: unknown, path: string, seen: WeakSet<object>, depth = 0): void {
	if (!isPlainObject(value) && !Array.isArray(value)) return;
	if (depth > 8) throw new GrafanaInputError(`${path} is nested too deeply`);
	if (typeof value === "object" && value !== null) {
		if (seen.has(value)) throw new GrafanaInputError(`${path} contains a cyclic value`);
		seen.add(value);
	}
	if (Array.isArray(value)) {
		value.forEach((item, index) => rejectCallerTransportFields(item, `${path}[${index}]`, seen, depth + 1));
	} else {
		for (const [key, child] of Object.entries(value)) {
			if (FORBIDDEN_KEYS.has(key.toLowerCase())) throw new GrafanaInputError(`${path}.${key} is not permitted`);
			rejectCallerTransportFields(child, `${path}.${key}`, seen, depth + 1);
		}
	}
}

function rejectExpressionModelDatasource(model: JsonObject, index: number): void {
	const datasource = model.datasource;
	if (isPlainObject(datasource) && isExpressionDatasource(datasource.type)) {
		throw new GrafanaInputError(`queries[${index}].datasource cannot be an expression datasource`);
	}
	if (typeof datasource === "string" && isExpressionDatasource(datasource)) {
		throw new GrafanaInputError(`queries[${index}].datasource cannot be an expression datasource`);
	}
}

export function prepareQueries(models: unknown, datasourceUidValue: unknown, datasourceTypeValue: unknown): PreparedQuery[] {
	const datasourceUid = validateString(datasourceUidValue, "datasourceUid", 128);
	const datasourceType = validateString(datasourceTypeValue, "datasourceType", 128);
	if (isExpressionDatasource(datasourceType)) throw new GrafanaInputError("expression datasources are not queryable");
	if (!Array.isArray(models) || models.length < 1 || models.length > MAX_QUERIES) {
		throw new GrafanaInputError(`queries must contain between 1 and ${MAX_QUERIES} models`);
	}

	const refIds = new Set<string>();
	return models.map((model, index) => {
		if (!isPlainObject(model)) throw new GrafanaInputError(`queries[${index}] must be an object`);
		rejectExpressionModelDatasource(model, index);
		rejectCallerTransportFields(model, `queries[${index}]`, new WeakSet<object>());
		const refId = validateString(model.refId, `queries[${index}].refId`, 64);
		if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(refId)) {
			throw new GrafanaInputError(`queries[${index}].refId must start with a letter and contain only letters, numbers, and underscores`);
		}
		if (refIds.has(refId)) throw new GrafanaInputError(`duplicate refId: ${refId}`);
		refIds.add(refId);
		return {
			...model,
			datasource: { uid: datasourceUid, type: datasourceType },
			refId,
			maxDataPoints: boundedInteger(model.maxDataPoints, `queries[${index}].maxDataPoints`, DEFAULT_DATAPOINTS, 1, MAX_DATAPOINTS),
			intervalMs: boundedInteger(model.intervalMs, `queries[${index}].intervalMs`, DEFAULT_INTERVAL_MS, MIN_INTERVAL_MS, MAX_INTERVAL_MS),
		};
	});
}

function boundedText(value: unknown, fallback = ""): string {
	if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return fallback;
	return String(value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_VALUE_STRING);
}

function shortError(value: unknown): string | undefined {
	if (value === undefined || value === null) return undefined;
	let candidate = value;
	if (isPlainObject(value)) candidate = value.message ?? value.errorMessage ?? value.reason ?? value.code;
	const text = boundedText(candidate);
	return text || (typeof value === "object" ? "Grafana plugin returned an error object" : undefined);
}

function safeValue(value: unknown): unknown {
	if (value === null || typeof value === "boolean") return value;
	if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
	if (typeof value === "string") return boundedText(value);
	return "[object omitted]";
}

function safeMap(value: unknown): Record<string, string> | undefined {
	if (!isPlainObject(value)) return undefined;
	const output: Record<string, string> = {};
	for (const [key, child] of Object.entries(value).slice(0, MAX_RULE_MAP_ENTRIES)) {
		const name = boundedText(key);
		const item = boundedText(child);
		if (name && item) output[name] = item;
	}
	return Object.keys(output).length ? output : undefined;
}

export function normalizeFrame(frame: unknown): { frame?: NormalizedFrame; hasData: boolean; malformed: boolean } {
	if (!isPlainObject(frame) || !isPlainObject(frame.schema) || !isPlainObject(frame.data) || !Array.isArray(frame.schema.fields) || !Array.isArray(frame.data.values)) {
		return { hasData: false, malformed: true };
	}
	const fields: NormalizedField[] = frame.schema.fields.slice(0, MAX_FRAME_FIELDS).map((field, index) => {
		const item = isPlainObject(field) ? field : {};
		const result: NormalizedField = { name: boundedText(item.name, `field${index}`) || `field${index}` };
		if (typeof item.type === "string") result.type = boundedText(item.type);
		const labels = safeMap(item.labels);
		if (labels) result.labels = labels;
		return result;
	});
	let truncated = frame.schema.fields.length > MAX_FRAME_FIELDS || frame.data.values.length > MAX_FRAME_FIELDS;
	const values: unknown[][] = [];
	let valueCount = 0;
	let hasData = false;
	for (const column of frame.data.values.slice(0, MAX_FRAME_FIELDS)) {
		if (!Array.isArray(column)) return { hasData: false, malformed: true };
		const boundedColumn: unknown[] = [];
		for (const value of column.slice(0, MAX_FRAME_ROWS)) {
			if (valueCount >= MAX_FRAME_VALUES) { truncated = true; break; }
			const safe = safeValue(value);
			boundedColumn.push(safe);
			valueCount += 1;
			if (value !== null && value !== undefined) hasData = true;
		}
		if (column.length > boundedColumn.length) truncated = true;
		values.push(boundedColumn);
		if (valueCount >= MAX_FRAME_VALUES) break;
	}
	const normalized: NormalizedFrame = { fields, values, rowCount: values.reduce((max, column) => Math.max(max, column.length), 0), valueCount };
	if (truncated) normalized.truncated = true;
	return { frame: normalized, hasData, malformed: false };
}

export function summarizeQueryResults(payload: unknown, refIds: readonly string[]): QuerySummary {
	const results = isPlainObject(payload) && isPlainObject(payload.results) ? payload.results : undefined;
	let summaryTruncated = false;
	const summaries = refIds.map((refId): QueryRefSummary => {
		const result = results?.[refId];
		if (!isPlainObject(result)) return { refId, state: "unverified", error: "Grafana returned no result for this refId" };
		const error = shortError(result.error ?? result.errorMessage);
		if (error) return { refId, state: "failed", error };
		if (result.status !== undefined && result.status !== null && ((typeof result.status === "string" && /error|fail/i.test(result.status)) || typeof result.status === "object")) {
			return { refId, state: "failed", error: shortError(result.status) ?? "Grafana plugin reported a failed result" };
		}
		if (result.frames !== undefined && !Array.isArray(result.frames)) return { refId, state: "unverified", error: "Grafana returned malformed frames" };
		const rawFrames = Array.isArray(result.frames) ? result.frames : [];
		if (rawFrames.length > MAX_FRAME_COUNT) summaryTruncated = true;
		const normalizedFrames: NormalizedFrame[] = [];
		let hasData = false;
		for (const rawFrame of rawFrames.slice(0, MAX_FRAME_COUNT)) {
			const normalized = normalizeFrame(rawFrame);
			if (normalized.malformed || !normalized.frame) return { refId, state: "unverified", error: "Grafana returned a malformed data frame" };
			normalizedFrames.push(normalized.frame);
			hasData ||= normalized.hasData;
			if (normalized.frame.truncated) summaryTruncated = true;
		}
		const resultSummary: QueryRefSummary = { refId, state: hasData ? "verified-data" : "verified-empty", frameCount: rawFrames.length, frames: normalizedFrames };
		if (rawFrames.length > MAX_FRAME_COUNT || normalizedFrames.some((frame) => frame.truncated)) resultSummary.truncated = true;
		return resultSummary;
	});
	const complete = summaries.every((item) => item.state === "verified-data" || item.state === "verified-empty");
	const verification = complete ? "verified" : summaries.some((item) => item.state === "failed") ? "failed" : "unverified";
	return { complete, verification, results: summaries, ...(summaryTruncated ? { truncated: true } : {}) };
}

export type AlertRule = {
	uid?: string;
	title: string;
	folderUID?: string;
	ruleGroup?: string;
	condition?: string;
	for?: string;
	noDataState?: string;
	execErrState?: string;
	isPaused?: boolean;
	labels?: Record<string, string>;
	annotations?: Record<string, string>;
	queryModels?: JsonObject[];
};

function mapRule(value: unknown): Record<string, string> | undefined {
	return safeMap(value);
}

export function summarizeRuleData(value: unknown): JsonObject[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const summaries: JsonObject[] = [];
	for (const item of value.slice(0, MAX_RULE_QUERY_MODELS)) {
		if (!isPlainObject(item)) continue;
		const model = isPlainObject(item.model) ? item.model : item;
		const summary: JsonObject = {};
		if (typeof item.refId === "string" || typeof model.refId === "string") summary.refId = boundedText(item.refId ?? model.refId);
		if (typeof item.queryType === "string" || typeof model.queryType === "string") summary.queryType = boundedText(item.queryType ?? model.queryType);
		if (isPlainObject(model.datasource)) {
			const datasource: JsonObject = {};
			if (typeof model.datasource.uid === "string") datasource.uid = boundedText(model.datasource.uid);
			if (typeof model.datasource.type === "string") datasource.type = boundedText(model.datasource.type);
			if (Object.keys(datasource).length) summary.datasource = datasource;
		}
		for (const key of ["expr", "query", "expression"]) if (typeof model[key] === "string") summary[key] = boundedText(model[key]);
		if (isPlainObject(model.relativeTimeRange)) summary.relativeTimeRange = { from: boundedText(model.relativeTimeRange.from), to: boundedText(model.relativeTimeRange.to) };
		if (!Object.keys(summary).length) summary.modelKeys = Object.keys(model).slice(0, MAX_RULE_MAP_ENTRIES).map(boundedText);
		summaries.push(summary);
	}
	return summaries.length ? summaries : undefined;
}

export function normalizeAlertRule(value: unknown, groupName?: string): AlertRule | undefined {
	if (!isPlainObject(value)) return undefined;
	const title = boundedText(value.title ?? value.alert ?? value.name);
	if (!title) return undefined;
	const rule: AlertRule = { title };
	for (const [key, target] of [["uid", "uid"], ["folderUID", "folderUID"], ["ruleGroup", "ruleGroup"], ["condition", "condition"], ["for", "for"], ["noDataState", "noDataState"], ["execErrState", "execErrState"]] as const) {
		const source = key === "ruleGroup" ? value[key] ?? groupName : value[key];
		if (source !== undefined) rule[target] = boundedText(source);
	}
	if (!rule.ruleGroup && groupName) rule.ruleGroup = boundedText(groupName);
	if (typeof value.isPaused === "boolean") rule.isPaused = value.isPaused;
	const labels = mapRule(value.labels); if (labels) rule.labels = labels;
	const annotations = mapRule(value.annotations); if (annotations) rule.annotations = annotations;
	const queryModels = summarizeRuleData(value.data);
	if (queryModels) rule.queryModels = queryModels;
	return rule;
}

function extractRuleGroups(payload: unknown): Array<{ name?: string; rules: unknown[] }> {
	const groups: Array<{ name?: string; rules: unknown[] }> = [];
	const add = (value: unknown, namespace?: string) => {
		if (!isPlainObject(value) || !Array.isArray(value.groups)) return;
		for (const group of value.groups) if (isPlainObject(group) && Array.isArray(group.rules)) groups.push({ name: boundedText(group.name ?? namespace), rules: group.rules });
	};
	if (isPlainObject(payload) && isPlainObject(payload.data)) add(payload.data);
	else if (isPlainObject(payload)) {
		add(payload);
		for (const [namespace, value] of Object.entries(payload)) add(value, namespace);
	}
	if (Array.isArray(payload)) for (const item of payload) add(item);
	return groups;
}

export function normalizeAlertRules(payload: unknown, source?: { uid?: string; type?: string }): AlertRule[] {
	const raw: AlertRule[] = [];
	if (Array.isArray(payload)) {
		for (const item of payload) { const rule = normalizeAlertRule(item); if (rule) raw.push(rule); }
	} else {
		for (const group of extractRuleGroups(payload)) for (const item of group.rules) {
			const rule = normalizeAlertRule(item, group.name);
			if (rule) raw.push(rule);
		}
	}
	if (source) for (const rule of raw) {
		if (!rule.uid) rule.uid = `${source.uid ?? "datasource"}:${rule.title}`.slice(0, MAX_VALUE_STRING);
	}
	return raw;
}

export type AlertSearchOptions = { query?: string; folderUID?: string; ruleGroup?: string; labels?: Record<string, string>; limit: number };

export function alertCoverageComplete(scope: "grafana" | "datasource" | "all", grafanaStatus: "checked" | "failed" | "not-checked", datasourceStatus: "checked" | "failed" | "not-checked", datasourceSkipped = false): boolean {
	return (scope !== "grafana" ? datasourceStatus === "checked" && !datasourceSkipped : true) && (scope !== "datasource" ? grafanaStatus === "checked" : true);
}

function searchableRule(rule: AlertRule): string {
	return [rule.uid, rule.title, rule.folderUID, rule.ruleGroup, rule.condition, ...Object.entries(rule.labels ?? {}).flat(), ...Object.entries(rule.annotations ?? {}).flat()].filter(Boolean).join(" ").toLowerCase();
}

export function filterAlertRules(rules: readonly AlertRule[], options: AlertSearchOptions): AlertRule[] {
	const query = options.query?.toLowerCase();
	return rules.filter((rule) => {
		if (query && !searchableRule(rule).includes(query)) return false;
		if (options.folderUID && rule.folderUID?.toLowerCase() !== options.folderUID.toLowerCase()) return false;
		if (options.ruleGroup && rule.ruleGroup?.toLowerCase() !== options.ruleGroup.toLowerCase()) return false;
		for (const [key, expected] of Object.entries(options.labels ?? {})) if (rule.labels?.[key]?.toLowerCase() !== expected.toLowerCase()) return false;
		return true;
	}).slice(0, Math.min(Math.max(options.limit, 1), MAX_ALERT_LIMIT));
}
