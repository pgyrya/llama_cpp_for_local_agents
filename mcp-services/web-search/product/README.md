# Product — web-search

## US-WS-1: Reliable web search for a local LLM

**As** the operator of a local llama.cpp setup, **I want** the model to be able to search the web and read pages through the web UI, **so that** it can answer questions about recent or niche topics.

Acceptance criteria:

1. A search for a plain-English query returns relevant results, and the top results yield readable page text.
2. Failures are visible to the model as clear messages (backend down, page unreachable, unsupported content) so it can retry or change strategy.
3. The combined we-related services can run without noticeable memory cost (up to 1GB). It runs no headless browsers.
4. The service does not depend on a third-party MCP project or fork that has to be tracked.
5. A prompt-injected model cannot use the page-fetch tool to reach services on the local network, including the llama server itself.

Related: [service specification](../specifications/service.md), [specifications](../specifications/README.md).
