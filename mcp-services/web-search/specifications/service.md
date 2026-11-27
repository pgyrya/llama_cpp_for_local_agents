# Specification: web-search service

**ID**: WS-SERVICE  
**Status**: Active  
**Request**: [US-WS-1](../product/README.md)  
**Source**: [src/server.mjs](../src/server.mjs), [src/tools.mjs](../src/tools.mjs), [src/ssrf.mjs](../src/ssrf.mjs), [src/http-fetch.mjs](../src/http-fetch.mjs), [src/params.mjs](../src/params.mjs), [src/config.mjs](../src/config.mjs)

## Purpose

Service-level behavior shared by all three tools: the MCP transport, argument handling, the page-fetch safety guard, resource limits, and the search backend. Tool-specific behavior is in the tool specifications: [WS-TOOL-1](full-web-search.md), [WS-TOOL-2](get-web-search-summaries.md) and [WS-TOOL-3](get-single-web-page-content.md). For the system view, see [docs/architecture.md](../../../docs/architecture.md).

## Design decisions

- **Search is delegated to a private SearXNG container.** Searching public engines directly from one host gets blocked by CAPTCHAs and anti-bot pages. Headless browsers from a single IP hit the same problem. SearXNG queries many engines and returns JSON. The search backend is one module, [src/searxng.mjs](../src/searxng.mjs), so a keyed API could replace it.
- **No headless browser.** Pages are fetched over plain HTTP and extracted with Mozilla Readability on a linkedom DOM. This keeps the image to about 190 MB and the process to about 30 MB idle.
- **Own HTTP client on `node:http(s)`, not `fetch`.** The address check runs in the socket `lookup` step, so it covers redirects and DNS rebinding.
- **Errors are tool results, not protocol errors.** Handlers return `isError` with a short message so the model can read it and react.
- **Parameters accept strings.** The llama.cpp UI and some models send numbers and booleans as strings ([src/params.mjs](../src/params.mjs)).
- **Stable interface.** Tool names are `full-web-search`, `get-web-search-summaries` and `get-single-web-page-content`. The UI config refers to the endpoint, not to the tools.
- **Four runtime dependencies, all exact-pinned** in [package.json](../package.json): the MCP SDK, zod, Readability and linkedom.

## Invariants and tests

| # | Invariant | Verified by |
| --- | --- | --- |
| S1 | Loopback, private, link-local, metadata and multicast addresses are refused, by literal IP, by hostname, and with IPv4-mapped IPv6 | [ssrf.test.mjs](../test/ssrf.test.mjs) "isPrivateAddress…", "fetchGuarded refuses private targets…" |
| S2 | Non-http(s) schemes are refused | [ssrf.test.mjs](../test/ssrf.test.mjs) "fetchGuarded refuses non-http(s) schemes" |
| S3 | With the guard on, a private target receives no request | [server.test.mjs](../test/server.test.mjs) "SSRF: with the guard on…" |
| S4 | Redirects are followed manually, each hop re-checked, at most 5 hops | [extract.test.mjs](../test/extract.test.mjs) "fetchPageText: failure modes…" ("Too many redirects"); redirect-to-private is a gap, see below |
| S5 | A download stops at `MAX_PAGE_BYTES` and the partial page is still extracted | [extract.test.mjs](../test/extract.test.mjs) "oversized pages are capped…" |
| S6 | An overall deadline applies, including slow-drip bodies | [extract.test.mjs](../test/extract.test.mjs) "failure modes…" (slow and drip cases) |
| S7 | Page fetches never exceed `FETCH_CONCURRENCY` across all sessions | [server.test.mjs](../test/server.test.mjs) "createGate caps in-flight work…" |
| S8 | Compressed (gzip, brotli) and non-UTF-8 pages are decoded | [extract.test.mjs](../test/extract.test.mjs) "html, gzip, brotli, redirect, latin1…" |
| S9 | Invalid arguments give `isError` results with a clear message, never a protocol failure | [server.test.mjs](../test/server.test.mjs) "invalid input yields isError…" |
| S10 | String-typed numbers and booleans are accepted; invalid values are rejected | [params.test.mjs](../test/params.test.mjs), [server.test.mjs](../test/server.test.mjs) "string-typed params…" |
| S11 | The search backend's errors map to clear messages (unreachable, timeout, 403 json disabled, 5xx, non-JSON) | [searxng.test.mjs](../test/searxng.test.mjs) "error mapping…"; [server.test.mjs](../test/server.test.mjs) "search backend down…" |
| S12 | `/health` reports status; OPTIONS, unknown paths, unknown sessions, missing session IDs and bad JSON give the documented HTTP codes | [server.test.mjs](../test/server.test.mjs) "HTTP layer…" |
| S13 | Sessions are closed on client DELETE and reaped after `SESSION_IDLE_MS` | [server.test.mjs](../test/server.test.mjs) "sessions are closed…", "idle sessions are reaped" |
| S14 | Container memory limits: 256 MB for the MCP container, 512 MB for SearXNG | Manual only, with `docker stats`; see gaps |

## Known limitations

1. **Upstream engines can block the host.** SearXNG queries engines that rate-limit or CAPTCHA a host IP. Tool outputs name the engines that did not respond. If quality drops, adjust [searxng/settings.yml](../searxng/settings.yml) or switch to a keyed API.
2. **No JavaScript rendering.** Single-page apps, paywalled pages and sites that block non-browser clients (HTTP 403 or 429, bot walls) fail with a short error. `full-web-search` still returns the search snippet for those results.
3. **PDFs and other binary types are not extracted.** They return an "Unsupported content type" error.
4. **Extraction quality varies.** Readability is tuned for articles. On listings, forums and docs it falls back to stripped body text, which may include menus.
5. **The SearXNG image is `latest`.** Pin a tag or digest in [docker-compose.yml](../../../docker-compose.yml) once you have confirmed a version. At startup the SearXNG log shows harmless "can't register engine" errors for engines that need extra data (openstreetmap, torch).
6. **Placeholder secret.** `SEARXNG_SECRET` defaults to a fixed string. That is acceptable only because SearXNG listens on loopback. Set your own value if you expose it.
7. **Language.** Results default to English (`SEARXNG_LANGUAGE`). `SEARXNG_LANGUAGE=all` may give better results for non-English queries; this was checked with one query only.
8. **No caching.** Repeated identical queries go to the engines again.
9. **No authentication on port 5005.** The MCP port is reachable from the network. Anyone who can reach it can run searches and fetch public pages through your IP. Fetched page text is untrusted input to the model (prompt injection), and nothing here sanitizes it.
10. **Networking.** `web-search-mcp` uses host networking so the llama.cpp proxy reaches it on `localhost:5005`. It reaches SearXNG at `127.0.0.1:8888`, the port SearXNG publishes on loopback.

## Testing state and gaps

S1 to S13 are covered by automated tests. S14 is checked manually. Gaps, with the reasoning:

- **Redirect to a private address** (S4): the fixture site is itself on loopback, so the test proves only that the first hop is refused. The check runs on every hop by construction (the same `follow()` path), but no test covers a public host redirecting to a private one. A test with a stubbed DNS lookup would close this.
- **DNS rebinding** (S1): covered by construction, since the check runs inside the socket `lookup`. There is no rebinding simulation.
- **Body-size limit on search requests** (`readJson`, 1 MB, returns 413): no test sends an oversized body.
- **Search-result private URLs**: the search path calls the same guarded fetch, so S1 and S3 apply, but no test feeds a private URL through a search result. A fake SearXNG returning a loopback URL would make this direct.
- **Llama.cpp MCP proxy path**: automated tests call the endpoint directly. The UI-to-proxy path needs a real prompt (see the [TODO](../TODO.md)).
- **Ranking quality and engine availability**: external and changing. Covered only by the live smoke test's minimum result count, see [README](README.md).
- **Resource limits (S14)**: verified by hand with `docker stats`, not automated.
