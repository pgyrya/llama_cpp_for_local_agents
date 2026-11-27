# web-search TODO

See the known limitations in [specifications/service.md](specifications/service.md); items below are actions.

## Follow-ups

- [ ] Run one real prompt per tool through the llama.cpp UI (after the next llama restart) and record it in the [sufficiency review](specifications/README.md#sufficiency-review).
- [ ] Pin the SearXNG image tag or digest in [docker-compose.yml](../../docker-compose.yml) once a version is confirmed good.
- [ ] Add a redirect-to-private test with a stubbed DNS lookup ([WS-TOOL-3](specifications/get-single-web-page-content.md)).
- [ ] Optional: PDF text extraction (for example `pdf-parse`) if PDFs turn out to matter.
- [ ] Optional: JavaScript-rendered pages via an on-demand headless browser fallback; only if plain fetch proves insufficient in practice (it brings back a large image and significant RAM use).
- [ ] Optional: small result cache (for example 5 min) to avoid repeated identical engine queries.
- [ ] Optional: authentication or LAN allow-list for port 5005, which is currently open to the network.
