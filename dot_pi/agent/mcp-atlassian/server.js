#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const HOME = homedir();
const sdkRoot = join(HOME, '.pi', 'agent', 'npm', 'node_modules');
const { McpServer } = await import(pathToFileURL(join(sdkRoot, '@modelcontextprotocol', 'sdk', 'dist', 'esm', 'server', 'mcp.js')).href);
const { StdioServerTransport } = await import(pathToFileURL(join(sdkRoot, '@modelcontextprotocol', 'sdk', 'dist', 'esm', 'server', 'stdio.js')).href);
const z = await import(pathToFileURL(join(sdkRoot, 'zod', 'v4', 'index.js')).href);

function trimTrailingSlash(value) {
  return String(value || '').replace(/\/+$/, '');
}

function loadConfig() {
  const configPath = process.env.CONFLUENCE_CONFIG || join(HOME, '.pi', 'agent', 'confluence.json');
  if (!existsSync(configPath)) {
    throw new Error(`Atlassian credentials not configured: missing ${configPath}`);
  }
  const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
  const rawBase = trimTrailingSlash(process.env.JIRA_BASE_URL || process.env.ATLASSIAN_BASE_URL || cfg.jiraBaseUrl || cfg.baseUrl || 'https://nebius.atlassian.net');
  const baseUrl = rawBase.includes('/wiki') ? rawBase.split('/wiki')[0] : rawBase;
  const rawConfluenceBase = trimTrailingSlash(process.env.CONFLUENCE_BASE_URL || cfg.confluenceBaseUrl || cfg.wikiBaseUrl || rawBase);
  const confluenceBaseUrl = rawConfluenceBase.includes('/wiki') ? rawConfluenceBase.split('/wiki')[0] + '/wiki' : `${rawConfluenceBase}/wiki`;
  const email = process.env.JIRA_EMAIL || process.env.ATLASSIAN_EMAIL || process.env.CONFLUENCE_EMAIL || cfg.email;
  const apiToken = process.env.JIRA_API_TOKEN || process.env.ATLASSIAN_API_TOKEN || process.env.CONFLUENCE_API_TOKEN || cfg.apiToken;
  const bearerToken = process.env.JIRA_BEARER_TOKEN || process.env.ATLASSIAN_BEARER_TOKEN || cfg.bearerToken;
  let authorization;
  if (bearerToken) authorization = `Bearer ${bearerToken}`;
  else if (email && apiToken) authorization = `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`;
  if (!authorization) {
    throw new Error('Atlassian credentials not configured: expected email + apiToken or bearerToken in ~/.pi/agent/confluence.json or environment');
  }
  return { baseUrl, confluenceBaseUrl, authorization };
}

function sanitizeMessage(message) {
  return String(message || '')
    .replace(/(Authorization\s*[:=]\s*)(Basic|Bearer)\s+[^\s"']+/gi, '$1$2 [redacted]')
    .replace(/\b(Basic|Bearer)\s+[A-Za-z0-9._~+/=-]{16,}/gi, '$1 [redacted]')
    .slice(0, 2000);
}

function apiErrorMessage(data, fallback) {
  const message = typeof data === 'object' && data ? JSON.stringify(data) : String(data || fallback);
  return sanitizeMessage(message);
}

async function atlassianRequest(serviceName, baseUrl, path, options = {}) {
  const url = `${baseUrl}${path}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      Authorization: options.authorization,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let data = text;
  try { data = text ? JSON.parse(text) : null; } catch {}
  if (!response.ok) {
    throw new Error(`${serviceName} API ${response.status} ${response.statusText}: ${apiErrorMessage(data, response.statusText)}`);
  }
  return data;
}

async function jiraRequest(path, options = {}) {
  const { baseUrl, authorization } = loadConfig();
  return atlassianRequest('Jira', baseUrl, path, { ...options, authorization });
}

async function confluenceRequest(path, options = {}) {
  const { confluenceBaseUrl, authorization } = loadConfig();
  return atlassianRequest('Confluence', confluenceBaseUrl, path, { ...options, authorization });
}

function userName(user) {
  return user?.displayName || user?.name || user?.emailAddress || null;
}

function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(adfToText).filter(Boolean).join('\n');
  if (typeof node !== 'object') return '';
  if (node.type === 'text') return node.text || '';
  const content = Array.isArray(node.content) ? node.content.map(adfToText).filter(Boolean) : [];
  const joined = content.join(node.type === 'paragraph' ? '' : '\n');
  return joined;
}

function decodeHtmlEntities(text) {
  const named = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™', bull: '•'
  };
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&([a-z][a-z0-9]+);/gi, (match, name) => named[name.toLowerCase()] ?? match);
}

function htmlToText(html) {
  return decodeHtmlEntities(String(html || '')
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|h[1-6]|tr|table|blockquote|pre|ul|ol)\s*>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseConfluencePageId(input) {
  const value = String(input || '').trim();
  if (/^\d+$/.test(value)) return value;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Confluence page URL is invalid and is not a numeric pageId');
  }
  const pageId = url.searchParams.get('pageId') || url.searchParams.get('contentId');
  if (pageId && /^\d+$/.test(pageId)) return pageId;
  const path = decodeURIComponent(url.pathname);
  const pageMatch = path.match(/\/pages\/(\d+)(?:\/|$)/);
  if (pageMatch) return pageMatch[1];
  throw new Error('Could not find a numeric Confluence pageId in the URL. Supported URLs include /pages/{pageId}/... and viewpage.action?pageId={pageId}.');
}

function cqlString(value) {
  return `"${String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function confluencePageUrl(page, confluenceBaseUrl) {
  const webui = page?._links?.webui;
  if (!webui) return undefined;
  if (/^https?:\/\//i.test(webui)) return webui;
  return `${confluenceBaseUrl}${webui.startsWith('/') ? webui : `/${webui}`}`;
}

function labelNames(page) {
  const labels = page?.metadata?.labels?.results;
  return Array.isArray(labels) ? labels.map((label) => label.name).filter(Boolean) : [];
}

function summarizeIssue(issue, includeDescription = false) {
  const f = issue.fields || {};
  const out = {
    key: issue.key,
    id: issue.id,
    url: issue.self ? issue.self.replace(/\/rest\/api\/3\/issue\/.*/, `/browse/${issue.key}`) : undefined,
    summary: f.summary || null,
    status: f.status?.name || null,
    assignee: userName(f.assignee),
    reporter: userName(f.reporter),
    type: f.issuetype?.name || null,
    priority: f.priority?.name || null,
    labels: f.labels || [],
    components: Array.isArray(f.components) ? f.components.map((c) => c.name) : [],
    fixVersions: Array.isArray(f.fixVersions) ? f.fixVersions.map((v) => v.name) : [],
    created: f.created || null,
    updated: f.updated || null,
  };
  if (includeDescription) out.descriptionText = adfToText(f.description).slice(0, 20000);
  return out;
}

function summarizeConfluencePage(page, { confluenceBaseUrl, includeBody = true, includeHtml = false } = {}) {
  const html = page?.body?.storage?.value || '';
  const out = {
    id: page.id,
    type: page.type,
    status: page.status,
    title: page.title,
    url: confluencePageUrl(page, confluenceBaseUrl),
    space: page.space ? { key: page.space.key, name: page.space.name } : undefined,
    version: page.version ? { number: page.version.number, when: page.version.when } : undefined,
    labels: labelNames(page),
  };
  if (includeBody) out.bodyText = htmlToText(html).slice(0, 50000);
  if (includeHtml) out.bodyHtml = html.slice(0, 50000);
  return out;
}

function fieldsList(fields, includeDescription = false) {
  const base = fields?.trim() || 'summary,status,assignee,reporter,issuetype,priority,labels,components,fixVersions,created,updated';
  return includeDescription && !base.split(',').includes('description') ? `${base},description` : base;
}

async function getConfluencePageById(pageId, { raw = false, includeBody = true, includeHtml = false } = {}) {
  const id = String(pageId || '').trim();
  if (!/^\d+$/.test(id)) throw new Error('Confluence pageId must be numeric');
  const expand = ['space', 'version', 'metadata.labels'];
  if (includeBody || includeHtml) expand.push('body.storage');
  const qs = new URLSearchParams({ expand: expand.join(',') });
  const page = await confluenceRequest(`/rest/api/content/${encodeURIComponent(id)}?${qs.toString()}`);
  if (raw) return page;
  const { confluenceBaseUrl } = loadConfig();
  return summarizeConfluencePage(page, { confluenceBaseUrl, includeBody, includeHtml });
}

async function getConfluencePageByUrl(url, options = {}) {
  return getConfluencePageById(parseConfluencePageId(url), options);
}

async function searchConfluence({ query, mode = 'text', limit = 10, spaceKey, includeBody = false, includeHtml = false, raw = false }) {
  const trimmedQuery = String(query || '').trim();
  if (!trimmedQuery) throw new Error('Confluence search query must not be empty');
  const clauses = [];
  if (spaceKey) clauses.push(`space = ${cqlString(spaceKey.trim())}`);
  clauses.push(mode === 'cql' ? `(${trimmedQuery})` : `type = page and text ~ ${cqlString(trimmedQuery)}`);
  const cql = clauses.join(' and ');
  const expand = ['space', 'version', 'metadata.labels'];
  if (includeBody || includeHtml) expand.push('body.storage');
  const qs = new URLSearchParams({ cql, limit: String(limit), expand: expand.join(',') });
  const data = await confluenceRequest(`/rest/api/content/search?${qs.toString()}`);
  if (raw) return data;
  const { confluenceBaseUrl } = loadConfig();
  return {
    cql,
    limit,
    size: data.size ?? (Array.isArray(data.results) ? data.results.length : 0),
    total: data.totalSize ?? data.size ?? null,
    results: (data.results || []).map((page) => summarizeConfluencePage(page, { confluenceBaseUrl, includeBody, includeHtml })),
  };
}

async function confluenceAuthStatus() {
  const { confluenceBaseUrl } = loadConfig();
  const me = await confluenceRequest('/rest/api/user/current');
  return {
    configured: true,
    baseUrl: confluenceBaseUrl,
    accountType: me.accountType || me.type || null,
    accountId: me.accountId || null,
    displayName: me.displayName || me.publicName || null,
  };
}

const server = new McpServer({ name: 'atlassian-jira', version: '1.1.0' });

server.registerTool('jira_get_issue', {
  description: 'Read a Jira issue using local Atlassian credentials from ~/.pi/agent/confluence.json. Returns selected issue fields; never returns credential values.',
  inputSchema: {
    issueKey: z.string().min(1).describe('Jira issue key, e.g. AIBE-3152'),
    fields: z.string().optional().describe('Optional comma-separated Jira fields to request'),
    includeDescription: z.boolean().default(false).describe('Include plain-text description, truncated to 20KB'),
    raw: z.boolean().default(false).describe('Return raw Jira JSON instead of normalized summary'),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
}, async ({ issueKey, fields, includeDescription, raw }) => {
  const key = issueKey.trim().toUpperCase();
  const qs = new URLSearchParams({ fields: fieldsList(fields, includeDescription) });
  const issue = await jiraRequest(`/rest/api/3/issue/${encodeURIComponent(key)}?${qs.toString()}`);
  const result = raw ? issue : summarizeIssue(issue, includeDescription);
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
});

server.registerTool('jira_search', {
  description: 'Run a read-only Jira JQL search using local Atlassian credentials. Returns normalized issue summaries by default.',
  inputSchema: {
    jql: z.string().min(1).describe('Jira Query Language string'),
    maxResults: z.number().int().min(1).max(50).default(10),
    fields: z.string().optional().describe('Optional comma-separated Jira fields to request'),
    includeDescription: z.boolean().default(false),
    raw: z.boolean().default(false),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
}, async ({ jql, maxResults, fields, includeDescription, raw }) => {
  const body = { jql, maxResults, fields: fieldsList(fields, includeDescription).split(',').map((s) => s.trim()).filter(Boolean) };
  let data;
  try {
    data = await jiraRequest('/rest/api/3/search', { method: 'POST', body: JSON.stringify(body) });
  } catch (error) {
    if (!String(error?.message || error).includes('410')) throw error;
    const qs = new URLSearchParams({ jql, maxResults: String(maxResults), fields: body.fields.join(',') });
    data = await jiraRequest(`/rest/api/3/search?${qs.toString()}`);
  }
  const result = raw ? data : { total: data.total, startAt: data.startAt, maxResults: data.maxResults, issues: (data.issues || []).map((issue) => summarizeIssue(issue, includeDescription)) };
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
});

server.registerTool('jira_auth_status', {
  description: 'Check whether local Atlassian/Jira credentials are configured and can call Jira /myself. Does not return credential values.',
  inputSchema: {},
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
}, async () => {
  const { baseUrl } = loadConfig();
  const me = await jiraRequest('/rest/api/3/myself');
  return { content: [{ type: 'text', text: JSON.stringify({ configured: true, baseUrl, accountType: me.accountType, displayName: me.displayName, emailAddress: me.emailAddress || null }, null, 2) }] };
});

server.registerTool('confluence_auth_status', {
  description: 'Check whether local Atlassian/Confluence credentials are configured and can call Confluence current user. Does not return credential values.',
  inputSchema: {},
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
}, async () => {
  const result = await confluenceAuthStatus();
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
});

server.registerTool('confluence_get_page', {
  description: 'Read a Confluence page by numeric pageId using local Atlassian credentials. Returns metadata and plain text body by default; never returns credential values.',
  inputSchema: {
    pageId: z.string().min(1).describe('Numeric Confluence page/content ID'),
    includeBody: z.boolean().default(true).describe('Include storage HTML converted to plain text, truncated to 50KB'),
    includeHtml: z.boolean().default(false).describe('Include raw storage HTML, truncated to 50KB'),
    raw: z.boolean().default(false).describe('Return raw Confluence JSON instead of normalized page data'),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
}, async ({ pageId, includeBody, includeHtml, raw }) => {
  const result = await getConfluencePageById(pageId, { raw, includeBody, includeHtml });
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
});

server.registerTool('confluence_get_page_by_url', {
  description: 'Read a Confluence page by URL. Supports URLs containing /pages/{pageId}/... or viewpage.action?pageId=...; never returns credential values.',
  inputSchema: {
    url: z.string().min(1).describe('Confluence page URL containing a numeric pageId'),
    includeBody: z.boolean().default(true).describe('Include storage HTML converted to plain text, truncated to 50KB'),
    includeHtml: z.boolean().default(false).describe('Include raw storage HTML, truncated to 50KB'),
    raw: z.boolean().default(false).describe('Return raw Confluence JSON instead of normalized page data'),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
}, async ({ url, includeBody, includeHtml, raw }) => {
  const result = await getConfluencePageByUrl(url, { raw, includeBody, includeHtml });
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
});

server.registerTool('confluence_search', {
  description: 'Run a read-only Confluence search. Text mode searches pages by text; CQL mode runs the provided CQL. Returns normalized page summaries by default.',
  inputSchema: {
    query: z.string().min(1).describe('Search text or a full CQL expression when mode is cql'),
    mode: z.enum(['text', 'cql']).default('text').describe('text builds a safe page text CQL query; cql runs the query as provided'),
    limit: z.number().int().min(1).max(25).default(10),
    spaceKey: z.string().optional().describe('Optional Confluence space key filter'),
    includeBody: z.boolean().default(false).describe('Include storage HTML converted to plain text for each result, truncated to 50KB'),
    includeHtml: z.boolean().default(false).describe('Include raw storage HTML for each result, truncated to 50KB'),
    raw: z.boolean().default(false).describe('Return raw Confluence JSON instead of normalized search data'),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
}, async ({ query, mode, limit, spaceKey, includeBody, includeHtml, raw }) => {
  const result = await searchConfluence({ query, mode, limit, spaceKey, includeBody, includeHtml, raw });
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
});

const transport = new StdioServerTransport();
await server.connect(transport);
