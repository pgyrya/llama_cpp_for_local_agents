# Specification: get-web-search-summaries

**ID**: WS-TOOL-2  
**Status**: Active  
**Request**: [US-WS-1](../product/README.md) · **Service**: [service.md](service.md)  
**Source**: tool definition in [src/tools.mjs](../src/tools.mjs) (`get-web-search-summaries`); SearXNG client in [src/searxng.mjs](../src/searxng.mjs)

## Purpose

Lightweight search: return titles, URLs and snippets only, without opening any result page. Cheapest option in time and context tokens.

## Parameters

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `query` | string (required) | | Search query |
| `limit` | number or numeric string | 5 | Results to return, 1 to 10 |
| `timeRange` | `day`/`week`/`month`/`year` | none | Recency filter |

## Returns

Text: header with count, then per result rank, title, URL, description. Trailing note lists unresponsive engines.

## Invariants and tests

| # | Invariant | Verified by |
| --- | --- | --- |
| 1 | Honors `limit`; results carry title, URL and snippet | [server.test.mjs](../test/server.test.mjs) "get-web-search-summaries: limit honoured…" |
| 2 | Never fetches result pages | same test (asserts no hits on the fixture site) |
| 3 | Duplicate URLs (trailing slash, fragment) are collapsed; non-http(s) and malformed rows are dropped | [searxng.test.mjs](../test/searxng.test.mjs) "ignores invalid time_range; de-duplicates…" |
| 4 | Empty or malformed backend payload gives an empty list, not a crash | "empty / malformed payloads…" |
| 5 | Backend errors map to clear messages (unreachable, 403 json disabled, 5xx, non-JSON, timeout) | "error mapping…" |
| 6 | Query is sent URL-encoded with `format=json`, language and optional `time_range` | "sends q/format/language/time_range…" |
| 7 | Live results are relevant and arrive in about 1 s | live: [smoke-live.mjs](../scripts/smoke-live.mjs) |

## Testing state and gaps

Covered as above. Not covered: very long queries and non-Latin queries (SearXNG handles encoding; low risk, untested). **TODO**: add one non-English query to the live smoke test if multilingual use matters.
