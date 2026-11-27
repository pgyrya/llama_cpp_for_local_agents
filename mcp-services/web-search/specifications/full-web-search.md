# Specification: full-web-search

**ID**: WS-TOOL-1  
**Status**: Active  
**Request**: [US-WS-1](../product/README.md) · **Service**: [service.md](service.md)  
**Source**: tool definition in [src/tools.mjs](../src/tools.mjs) (`full-web-search`); formatting in [src/format.mjs](../src/format.mjs)

## Purpose

Search the web and return the top results together with the readable text of each page, so the model can answer from sources in one call.

## Parameters

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `query` | string (required) | | Search query |
| `limit` | number or numeric string | 5 | Results to return, 1 to 10 |
| `includeContent` | boolean or `"true"`/`"false"` | true | Fetch page text |
| `maxContentLength` | number or string | 2000 | Max characters per result; `0` means unlimited |
| `timeRange` | `day`/`week`/`month`/`year` | none | Recency filter forwarded to SearXNG |

## Returns

Text: header with query and result count, a `Status` line (found / returned / extracted / failed), then per result: rank, title, URL, snippet, and either `Full Content` or `Content Extraction Failed` with the reason. A trailing note lists search engines that did not respond.

## Invariants and tests

Test files: [server.test.mjs](../test/server.test.mjs) (E2E over the real MCP protocol), [params.test.mjs](../test/params.test.mjs), [searxng.test.mjs](../test/searxng.test.mjs). Live: [smoke-live.mjs](../scripts/smoke-live.mjs).

| # | Invariant | Verified by |
| --- | --- | --- |
| 1 | Exactly `limit` results are returned when at least that many exist | `server.test.mjs`: "dead pages are skipped…", "string-typed params…" |
| 2 | Pages that fail to load are replaced by spare candidates (`limit + 2` fetched) in rank order | "dead pages are skipped in favour of spare candidates" |
| 3 | If too few pages load, remaining rows are still returned with snippet and failure reason | "when too few pages are fetchable…" |
| 4 | Content is truncated to `maxContentLength` (default 2000) with a visible marker; `0` disables | "…content truncated", "default content cap…", `params.test.mjs` |
| 5 | `includeContent=false` fetches no pages | "string-typed params… includeContent=false fetches nothing" |
| 6 | String-typed numbers/booleans (llama.cpp UI) are accepted; invalid values give a clear `isError` message | "string-typed params…", "invalid input yields isError…", `params.test.mjs` |
| 7 | `timeRange` reaches the search backend; invalid values are ignored | "timeRange forwarded", `searxng.test.mjs` "ignores invalid time_range" |
| 8 | Zero results is a normal message naming unresponsive engines, not an error | "no results: friendly message…" |
| 9 | Backend down / slow / misconfigured gives a specific `isError` message | "search backend down…", `searxng.test.mjs` "error mapping" |
| 10 | Page fetching never exceeds the process-wide concurrency cap | "createGate caps in-flight work…" |
| 11 | Private-address URLs are not fetched when they appear in search results (same guarded fetch as WS-TOOL-3) | Shared code path only; direct check is a gap, see below |
| 12 | Against the real stack, a plain-English query returns relevant results and extracts pages | live: `npm run smoke` |

## Testing state and gaps

Invariants 1 to 11 are covered by hermetic automated tests; 12 by the live smoke test only (depends on internet and engines, so it is deliberately not in `npm test`).

Not covered, with reasoning:

- **Private URL inside a search result** (invariant 11): no test feeds one through SearXNG. The search path calls the same `fetchPage` as the single-page tool, so the SSRF tests cover the shared code. A test with a fake SearXNG that returns a loopback URL would make this direct; this is a planned addition.
- **Ranking quality**: determined by SearXNG. Checked by eye and by the smoke test's result counts only.
- **Concurrent sessions**: the fetch gate is tested in isolation, not under real parallel tool calls.

**TODO**: decide whether a small set of query/expected-domain pairs should be added to the live smoke test to detect search-quality regressions.
