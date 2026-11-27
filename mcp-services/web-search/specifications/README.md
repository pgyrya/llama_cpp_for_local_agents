# Specifications — web-search

Specifications for the web-search MCP service. Service overview: [../README.md](../README.md).

Each functional specification lists its invariants, the tests that check them, and its testing gaps, so the testing state sits next to the behavior it describes.

| File | Covers |
| --- | --- |
| [service.md](service.md) (WS-SERVICE) | Transport, argument handling, the fetch safety guard, resource limits, design decisions, known limitations |
| [full-web-search.md](full-web-search.md) (WS-TOOL-1) | Search and fetch page content |
| [get-web-search-summaries.md](get-web-search-summaries.md) (WS-TOOL-2) | Search, snippets only |
| [get-single-web-page-content.md](get-single-web-page-content.md) (WS-TOOL-3) | Extract the text of one URL |

Architecture diagrams are in [docs/architecture.md](../../../docs/architecture.md).

## Testing strategy

| Layer | Where | Needs internet | Cost |
| --- | --- | --- | --- |
| Unit and component | [params](../test/params.test.mjs), [searxng](../test/searxng.test.mjs), [extract](../test/extract.test.mjs), [ssrf](../test/ssrf.test.mjs) | no | well under a second |
| End to end over the MCP protocol | [server.test.mjs](../test/server.test.mjs): real SDK client and HTTP server, fake SearXNG, local fixture website ([helpers.mjs](../test/helpers.mjs)) | no | a few seconds; one test waits about 3 s for session reaping |
| Live smoke | [smoke-live.mjs](../scripts/smoke-live.mjs) against the running containers | yes | 5 searches and 1 page fetch by default; each extra `--repeat` round adds 4 searches |

Run `npm test` for the first two layers (about 8 s in total) and `npm run smoke` for the live check, see [README](../README.md). The hermetic suite never contacts real search engines, so it cannot get the host IP rate-limited, and it needs no browsers.

[helpers.mjs](../test/helpers.mjs) serves each failure that real pages produce: compressed bodies, wrong charsets, redirects and loops, 404s, PDFs, empty and JavaScript-only pages, a page far larger than the download cap, a slow page and a slow-drip page.

## Sufficiency review

Goal: the model gets relevant results and readable pages reliably, errors are understandable, and the service is cheap and safe.

- **Protocol and argument handling**: well covered, including the string-typed arguments sent by the llama.cpp UI.
- **Failure handling**: every failure class in the code has a test.
- **Safety**: the guard is tested by literal IP, hostname and scheme. Redirect-to-private, DNS rebinding and private URLs inside search results are gaps, listed in [service.md](service.md).
- **Not covered, by design**: result relevance and engine availability, which are external and change over time. The live smoke test asserts only a minimum result count and that pages extract, so it would not catch subtly worse ranking.
- **Not covered, worth a look**: the llama.cpp MCP proxy between the UI and this server. See the [TODO](../TODO.md).
