// Runtime configuration, read from environment variables once at startup.
// Every variable has a default so the server runs with zero configuration
// next to the SearXNG container defined in docker-compose.yml.

function int(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

function bool(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes'].includes(raw.toLowerCase());
}

export function loadConfig() {
  return {
    host: process.env.MCP_HOST || '0.0.0.0',
    port: int('MCP_PORT', 5005),
    searxngUrl: (process.env.SEARXNG_URL || 'http://127.0.0.1:8888').replace(/\/+$/, ''),
    searxngLanguage: process.env.SEARXNG_LANGUAGE || 'en',
    searchTimeoutMs: int('SEARCH_TIMEOUT_MS', 12000),
    fetchTimeoutMs: int('FETCH_TIMEOUT_MS', 8000),
    maxPageBytes: int('MAX_PAGE_BYTES', 2 * 1024 * 1024),
    maxRedirects: int('MAX_REDIRECTS', 5),
    fetchConcurrency: int('FETCH_CONCURRENCY', 4),
    defaultMaxContentLength: int('DEFAULT_MAX_CONTENT_LENGTH', 2000),
    // SSRF guard: by default pages on loopback / private / link-local
    // addresses are refused, so a prompt-injected model cannot probe the LAN.
    allowPrivateUrls: bool('ALLOW_PRIVATE_URLS', false),
    sessionIdleMs: int('SESSION_IDLE_MS', 30 * 60 * 1000),
    userAgent:
      process.env.FETCH_USER_AGENT ||
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  };
}
