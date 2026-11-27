# Architecture

## System Overview

```mermaid
flowchart TB
  subgraph llama["local-llm container (host network)"]
    UI["Web UI<br/>port 41980"]
    PROXY["MCP proxy<br/>reads ui-config.json"]
    UI --> PROXY
  end

  subgraph search["web-search services"]
    MCP["web-search-mcp<br/>port 5005"]
    SX["searxng<br/>127.0.0.1:8888"]
    MCP -->|"JSON search"| SX
  end

  PROXY -->|"Streamable HTTP /mcp"| MCP
  SX -->|"queries"| ENG["Upstream search engines"]
  MCP -->|"guarded HTTP GET"| WEB["Public web pages"]
```

The web search services are specified in [web-search service](../mcp-services/web-search/specifications/service.md).

### Web search request flow

```mermaid
sequenceDiagram
  participant Model as Model via llama.cpp
  participant MCP as web-search-mcp
  participant SX as SearXNG
  participant Web as Result pages

  Model->>MCP: full-web-search(query, limit, options)
  MCP->>SX: GET /search?q=...&format=json
  SX-->>MCP: ranked results
  Note over MCP: de-duplicate by URL, keep rank order
  loop limit + 2 candidates, at most FETCH_CONCURRENCY in flight
    MCP->>Web: GET page (address-guarded, size and time capped)
    Web-->>MCP: HTML, or an error
  end
  MCP-->>Model: top results with content, or the failure reason per result
```

## Component Details

### llama.cpp Server

- **Image**: `ghcr.io/ggml-org/llama.cpp:server-cuda` (re-pull to get the latest updates)
- **Port**: 41980 (host network mode)
- **Models**: Mounted from `./models/` (read-only)
- **Config**: `ui-config.json` is mounted from `.config/`

### MCP Services

| Service | Port | Description |
| --------- | ------ | ------------- |
| web-search | 5005 | Web search and page extraction; uses the private `searxng` backend on 127.0.0.1:8888 (see [service specification](../mcp-services/web-search/specifications/service.md)) |
| searxng | 8888 (loopback only) | Metasearch backend for web-search |

### Configuration Files

- `docker-compose.yml` — Docker service definitions and model parameters
- `.config/ui-config.json` — UI-specific MCP client configuration, mounted into the llama container
- `.config/mcp-config.json` — not present and not used

## Data Flow

1. User interacts with Web UI at `http://localhost:41980`
2. llama.cpp server reads the MCP server list from the mounted `ui-config.json`
3. MCP proxy routes tool calls to registered MCP servers
4. MCP servers (web-search, etc.) execute tools and return results
5. Results are displayed in the Web UI and the LLM reasons about them in an iterative way

## File Structure

```
llama_cpp/
├── docker-compose.yml          # Docker service definitions
├── .config/
│   └── ui-config.json          # UI configuration
├── models/                     # GGUF model files
├── mcp-services/               # MCP server implementations
│   ├── web-search/
│   └── .../
├── specifications/             # Feature specifications
└── docs/                       # Documentation (this file)
```
