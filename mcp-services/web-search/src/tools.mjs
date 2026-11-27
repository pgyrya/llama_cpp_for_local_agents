import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { fetchPageText } from './extract.mjs';
import { formatFullSearch, formatPage, formatSummaries } from './format.mjs';
import { boolParam, intParam, maxLengthParam, ParamError } from './params.mjs';
import { searchSearxng, SearchError } from './searxng.mjs';

const num = z.union([z.number(), z.string()]);
const timeRange = z
  .enum(['day', 'week', 'month', 'year'])
  .optional()
  .describe('Restrict results to this recency window (useful for news / "latest" queries)');

// Spare candidates fetched beyond `limit`, so dead/blocked pages can be replaced.
const SPARE_CANDIDATES = 2;

/** Run `fn` over `items` with at most `n` in flight; preserves order. */
export async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    })
  );
  return out;
}

function toolResult(text) {
  return { content: [{ type: 'text', text }] };
}
function toolError(e) {
  const known = e instanceof ParamError || e instanceof SearchError;
  return { isError: true, content: [{ type: 'text', text: known ? e.message : `Error: ${e.message || e}` }] };
}
function guarded(handler) {
  return async (args) => {
    try {
      return await handler(args ?? {});
    } catch (e) {
      return toolError(e);
    }
  };
}

function requireQuery(args) {
  if (typeof args.query !== 'string' || !args.query.trim()) {
    throw new ParamError('Invalid arguments: query is required and must be a non-empty string');
  }
  return args.query.trim();
}

/** Process-wide cap on in-flight page fetches, shared by all sessions. */
export function createGate(max) {
  let active = 0;
  const waiting = [];
  return async (fn) => {
    // A finishing task hands its slot straight to the next waiter (no overshoot).
    if (active >= max) await new Promise((r) => waiting.push(r));
    else active++;
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
const gates = new Map();
function gateFor(max) {
  if (!gates.has(max)) gates.set(max, createGate(max));
  return gates.get(max);
}

export function createMcpServer(config, { fetchPage: rawFetchPage = fetchPageText, search = searchSearxng, mapper = mapLimit } = {}) {
  const gate = gateFor(config.fetchConcurrency);
  const fetchPage = (url, cfg) => gate(() => rawFetchPage(url, cfg));
  const server = new McpServer({ name: 'web-search-mcp', version: '1.0.0' });

  server.tool(
    'full-web-search',
    'Search the web and fetch the readable text of the top results. Use get-web-search-summaries for a lighter alternative.',
    {
      query: z.string().describe('Search query to execute'),
      limit: num.optional().describe('Number of results to return (1-10, default 5)'),
      includeContent: z.union([z.boolean(), z.string()]).optional().describe('Whether to fetch page content (default true)'),
      maxContentLength: num.optional().describe(`Maximum characters per result content; 0 means no limit (default ${config.defaultMaxContentLength})`),
      timeRange,
    },
    guarded(async (args) => {
      const query = requireQuery(args);
      const limit = intParam(args.limit, { name: 'limit', min: 1, max: 10, fallback: 5 });
      const includeContent = boolParam(args.includeContent, true);
      const maxLength = maxLengthParam(args.maxContentLength, config.defaultMaxContentLength);

      const { results: found, unresponsive } = await search(config, { query, timeRange: args.timeRange });
      if (found.length === 0) {
        return toolResult(`No results found for "${query}".${unresponsive.length ? ` Engines that did not respond: ${unresponsive.join(', ')}.` : ''}`);
      }

      let results = found.slice(0, limit);
      let status = `${found.length} found; ${results.length} returned; content not requested`;
      if (includeContent) {
        const candidates = found.slice(0, Math.min(limit + SPARE_CANDIDATES, found.length));
        const fetched = await mapper(candidates, config.fetchConcurrency, async (r) => {
          try {
            const page = await fetchPage(r.url, config);
            return { ...r, content: page.text };
          } catch (e) {
            return { ...r, error: e.message || String(e) };
          }
        });
        // Rank order, successes first up to `limit`; top up with snippet-only rows.
        const ok = fetched.filter((r) => r.content);
        const rest = [...fetched.filter((r) => !r.content), ...found.slice(candidates.length)];
        results = [...ok, ...rest].slice(0, limit);
        // Restore search rank among the chosen rows.
        results.sort((a, b) => found.findIndex((f) => f.url === a.url) - found.findIndex((f) => f.url === b.url));
        const okCount = results.filter((r) => r.content).length;
        status = `${found.length} found; ${results.length} returned; content extracted: ${okCount}; failed: ${results.filter((r) => r.error).length}`;
      }
      return toolResult(formatFullSearch({ query, results, status, unresponsive }, maxLength));
    })
  );

  server.tool(
    'get-web-search-summaries',
    'Search the web and return only result snippets without following links.',
    {
      query: z.string().describe('Search query to execute'),
      limit: num.optional().describe('Number of results to return (1-10, default 5)'),
      timeRange,
    },
    guarded(async (args) => {
      const query = requireQuery(args);
      const limit = intParam(args.limit, { name: 'limit', min: 1, max: 10, fallback: 5 });
      const { results, unresponsive } = await search(config, { query, timeRange: args.timeRange });
      if (results.length === 0) {
        return toolResult(`No results found for "${query}".${unresponsive.length ? ` Engines that did not respond: ${unresponsive.join(', ')}.` : ''}`);
      }
      return toolResult(formatSummaries(query, results.slice(0, limit), unresponsive));
    })
  );

  server.tool(
    'get-single-web-page-content',
    'Extract and return the readable text of a single web page URL (HTML or plain text; PDFs are not supported).',
    {
      url: z.string().describe('The http(s) URL of the web page'),
      maxContentLength: num.optional().describe(`Maximum characters to return; 0 means no limit (default ${config.defaultMaxContentLength * 5})`),
    },
    guarded(async (args) => {
      let url;
      try {
        url = new URL(args.url);
      } catch {
        throw new ParamError('Invalid arguments: url must be a valid absolute URL');
      }
      const maxLength = maxLengthParam(args.maxContentLength, config.defaultMaxContentLength * 5);
      const page = await fetchPage(url.toString(), config);
      return toolResult(formatPage(page, maxLength));
    })
  );

  return server;
}
