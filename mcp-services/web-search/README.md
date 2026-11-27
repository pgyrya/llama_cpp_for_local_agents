# web-search MCP service

A small MCP server (Streamable HTTP, port `5005`) that gives the llama.cpp web UI three tools: web search, search with page content, and single-page extraction. It has **no dependency on any third-party MCP project**: search is delegated to a self-hosted [SearXNG](https://docs.searxng.org/) container, and page text is fetched and extracted by this folder's own code.

- Why it exists / user story: [product/README.md](product/README.md)
- Service specification (design decisions, safety invariants, known limitations): [specifications/service.md](specifications/service.md)
- Tool specifications and testing state: [specifications/README.md](specifications/README.md)
- Open issues and ideas: [TODO.md](TODO.md)

## Run

From the repository root (this starts only the two search services and leaves the `llama` service alone):

```bash
docker compose up -d --build searxng web-search-mcp
```

Endpoint for llama.cpp's MCP Servers tab (Streamable HTTP, not WebSocket): `http://localhost:5005/mcp` (also reachable from other machines via the host IP). The UI entry lives in [.config/ui-config.json](../../.config/ui-config.json).

SearXNG is published on `127.0.0.1:8888` only. Set `SEARXNG_SECRET` in a `.env` file next to `docker-compose.yml` to replace the placeholder secret. Design decisions and known limitations are in [specifications/service.md](specifications/service.md).

## Configuration

All settings are environment variables with defaults; they are listed in one place, [src/config.mjs](src/config.mjs) (set them under `web-search-mcp.environment` in [docker-compose.yml](../../docker-compose.yml)). SearXNG's own settings (engines, timeouts, output formats) are in [searxng/settings.yml](searxng/settings.yml).

## Layout

| Path | Contents |
| ---- | ---- |
| [src/server.mjs](src/server.mjs) | HTTP transport: sessions, CORS, `/health`, idle-session reaping |
| [src/tools.mjs](src/tools.mjs) | The three tool definitions and the fetch concurrency gate |
| [src/searxng.mjs](src/searxng.mjs) | SearXNG JSON client |
| [src/http-fetch.mjs](src/http-fetch.mjs), [src/ssrf.mjs](src/ssrf.mjs) | Guarded page download (redirects, size/time caps, private-address blocking) |
| [src/extract.mjs](src/extract.mjs) | HTML to readable text (Readability + fallback) |
| [src/params.mjs](src/params.mjs), [src/format.mjs](src/format.mjs) | Argument normalisation; result text formatting |
| [test/](test) | Hermetic automated tests (no internet needed) |
| [scripts/smoke-live.mjs](scripts/smoke-live.mjs) | Live check against the running stack |

## Testing

```bash
npm ci
npm test            # hermetic: fake SearXNG + local fixture website, real MCP client over HTTP
npm run smoke       # live: needs the stack running and internet access
```

What each test file covers, and the gaps that remain, is recorded in the [testing strategy](specifications/README.md#testing-strategy).
