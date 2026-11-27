# Specification: get-single-web-page-content

**ID**: WS-TOOL-3  
**Status**: Active  
**Request**: [US-WS-1](../product/README.md) · **Service**: [service.md](service.md)  
**Source**: tool definition in [src/tools.mjs](../src/tools.mjs); download in [src/http-fetch.mjs](../src/http-fetch.mjs); address guard in [src/ssrf.mjs](../src/ssrf.mjs); extraction in [src/extract.mjs](../src/extract.mjs)

## Purpose

Fetch one known URL and return its readable text (HTML main content, or plain text/JSON/XML as-is).

## Parameters

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `url` | string (required) | | Absolute http(s) URL |
| `maxContentLength` | number or string | 10000 (5 x the per-result default) | Max characters; `0` means unlimited |

## Returns

Text: source URL (final URL after redirects), title, word count, content length, then content (with a truncation marker when cut).

## Invariants and tests

Test files: [extract.test.mjs](../test/extract.test.mjs), [ssrf.test.mjs](../test/ssrf.test.mjs), [server.test.mjs](../test/server.test.mjs).

| # | Invariant | Verified by |
| --- | --- | --- |
| 1 | Article text is kept; nav, footer, script and style noise is removed | `extract.test.mjs` "keeps article text and drops…noise" |
| 2 | Non-article HTML falls back to body text; empty or garbage input never throws | "falls back to body text…", "tolerates garbage input…" |
| 3 | gzip, gzip and brotli bodies, redirects (final URL reported) and non-UTF-8 charsets are handled | "html, gzip, brotli, redirect, latin1 charset, plain text" |
| 4 | HTTP errors, redirect loops, empty pages, JS-only pages, timeouts (including slow-drip) and refused connections give short readable errors | "failure modes give short, model-readable errors" |
| 5 | PDFs and other binary types return "Unsupported content type" | same test; E2E in `server.test.mjs` "invalid input…" |
| 6 | Pages above `MAX_PAGE_BYTES` are truncated while downloading (bounded memory) and still extracted | "oversized pages are capped…" |
| 7 | Private, loopback, link-local and metadata addresses are refused, by literal IP, by hostname, and on redirects; non-http(s) schemes are refused; nothing reaches the target | `ssrf.test.mjs` (4 tests), `server.test.mjs` "SSRF…" |
| 8 | Invalid URL or arguments give an `isError` message | "invalid input yields isError…" |
| 9 | `maxContentLength` is honored; `0` returns everything | "get-single-web-page-content: extracts, reports title…" |
| 10 | Live: a real site extracts; the llama server port and the cloud metadata address are refused by the running server | live: [smoke-live.mjs](../scripts/smoke-live.mjs) |

## Testing state and gaps

Redirect-to-private is tested only indirectly: the fixture site itself is on loopback, so the test proves the guard blocks the first hop and that every hop goes through the same check (code path shared in `follow()`), but it does not exercise a public host that redirects to a private one. **TODO**: add that case with a stubbed DNS lookup, or a test seam for the first hop. DNS-rebinding protection (check inside socket `lookup`) is by construction and covered by the `localhost` hostname test, not by a rebinding simulation.
