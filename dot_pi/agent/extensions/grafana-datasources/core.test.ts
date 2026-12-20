import test from "node:test";
import assert from "node:assert/strict";
import {
	GrafanaInputError, MAX_DATAPOINTS, MIN_INTERVAL_MS, MAX_QUERIES, MAX_FRAME_ROWS, MAX_ALERT_LIMIT,
	prepareQueries, summarizeQueryResults, normalizeAlertRules, filterAlertRules, alertCoverageComplete,
} from "./core.ts";

test("prepareQueries forces identity and bounds plugin controls", () => {
	const original = { refId: "A", expr: "up{orig_workspace=\"ai-studio-be\"}", datasource: { uid: "caller", type: "prometheus" }, maxDataPoints: Number.MAX_SAFE_INTEGER, intervalMs: 1 };
	const [prepared] = prepareQueries([original], "vm-prod", "victoriametrics-metrics-datasource");
	assert.deepEqual(prepared.datasource, { uid: "vm-prod", type: "victoriametrics-metrics-datasource" });
	assert.equal(prepared.maxDataPoints, MAX_DATAPOINTS); assert.equal(prepared.intervalMs, MIN_INTERVAL_MS);
	assert.deepEqual(original.datasource, { uid: "caller", type: "prometheus" });
});

test("prepareQueries rejects transport, expression, duplicate, and count violations", () => {
	assert.throws(() => prepareQueries([{ refId: "A", headers: {} }], "vm", "victoriametrics-metrics-datasource"), GrafanaInputError);
	assert.throws(() => prepareQueries([{ refId: "A", datasource: { type: "ExPrEsSiOn" } }], "vm", "victoriametrics-metrics-datasource"), /expression datasource/);
	assert.throws(() => prepareQueries([{ refId: "A" }], "vm", "EXPRESSION"), /expression datasources/);
	assert.throws(() => prepareQueries([{ refId: "A" }, { refId: "A" }], "vm", "victoriametrics-metrics-datasource"), /duplicate refId/);
	assert.throws(() => prepareQueries(Array.from({ length: MAX_QUERIES + 1 }, (_, i) => ({ refId: `Q${i}` })), "vm", "victoriametrics-metrics-datasource"), /between 1 and/);
});

test("query frames expose bounded values and distinguish true empty", () => {
	const summary = summarizeQueryResults({ results: {
		A: { frames: [{ schema: { fields: [{ name: "time", type: "time" }, { name: "value", type: "number", labels: { job: "api" }, config: { raw: "omit" } }] }, data: { values: [[1000, 2000], [0, 2]] }, meta: { raw: "omit" } }] },
		B: { frames: [{ schema: { fields: [{ name: "value" }] }, data: { values: [[], []] } }] },
		C: { frames: [{ schema: { fields: [{ name: "value" }] }, data: { values: [Array(MAX_FRAME_ROWS + 20).fill("x")] } }] },
	}}, ["A", "B", "C"]);
	assert.equal(summary.results[0].state, "verified-data"); assert.deepEqual(summary.results[0].frames?.[0].values, [[1000, 2000], [0, 2]]);
	assert.equal(summary.results[0].frames?.[0].fields[1].labels?.job, "api"); assert.equal("meta" in (summary.results[0].frames?.[0] ?? {}), false); assert.equal("config" in (summary.results[0].frames?.[0].fields[1] ?? {}), false); assert.equal(summary.results[1].state, "verified-empty");
	assert.equal(summary.results[2].truncated, true); assert.equal(summary.results[2].frames?.[0].values[0].length, MAX_FRAME_ROWS);
});

test("query summary handles object plugin errors, failed status, and malformed frames", () => {
	const summary = summarizeQueryResults({ results: {
		A: { error: { message: "plugin rejected query" } }, B: { status: { code: "failed" } }, C: { frames: [{ schema: {}, data: {} }] },
	} }, ["A", "B", "C", "D"]);
	assert.deepEqual(summary.results.map((result) => result.state), ["failed", "failed", "unverified", "unverified"]);
	assert.equal(summary.results[0].error, "plugin rejected query"); assert.equal(summary.complete, false);
});

test("alert rules normalize and filter labels case-insensitively", () => {
	const rules = normalizeAlertRules([{ uid: "r1", title: "API latency", folderUID: "f1", ruleGroup: "SLO", condition: "B", labels: { team: "Platform", severity: "page" }, annotations: { summary: "High" }, data: [{ refId: "A", model: { expr: "rate(x[5m])", datasource: { uid: "vm", type: "prometheus" }, secret: "not returned" } }] }]);
	assert.equal(rules[0].queryModels?.[0].expr, "rate(x[5m])"); assert.equal(rules[0].queryModels?.[0].secret, undefined);
	assert.equal(filterAlertRules(rules, { query: "LATENCY", folderUID: "F1", ruleGroup: "slo", labels: { team: "platform" }, limit: MAX_ALERT_LIMIT }).length, 1);
	assert.equal(filterAlertRules(rules, { labels: { team: "other" }, limit: 10 }).length, 0);
});

test("alert coverage is complete only for requested, fully checked sources", () => {
	assert.equal(alertCoverageComplete("grafana", "checked", "not-checked"), true);
	assert.equal(alertCoverageComplete("datasource", "not-checked", "checked"), true);
	assert.equal(alertCoverageComplete("all", "checked", "checked"), true);
	assert.equal(alertCoverageComplete("all", "checked", "checked", true), false);
	assert.equal(alertCoverageComplete("all", "checked", "failed"), false);
});

test("datasource Prometheus and Loki rule groups normalize to compact matches", () => {
	const prometheus = normalizeAlertRules({ status: "success", data: { groups: [{ name: "ops", rules: [{ alert: "DiskFull", expr: "node_filesystem", labels: { team: "ops" }, annotations: { runbook: "x" } }] }] } }, { uid: "vm" });
	const loki = normalizeAlertRules({ ns: { groups: [{ name: "logs", rules: [{ alert: "ErrorBurst", expr: "sum(rate({app=~\\\"api\\\"}[5m]))" }] }] } }, { uid: "loki" });
	assert.equal(prometheus[0].title, "DiskFull"); assert.equal(prometheus[0].ruleGroup, "ops"); assert.equal(prometheus[0].uid, "vm:DiskFull");
	assert.equal(loki[0].ruleGroup, "logs"); assert.equal(loki[0].title, "ErrorBurst");
});
