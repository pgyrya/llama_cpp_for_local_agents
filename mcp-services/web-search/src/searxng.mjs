const TIME_RANGES = ['day', 'week', 'month', 'year'];

export class SearchError extends Error {}

/**
 * Query SearXNG's JSON API. Returns { results, engines, unresponsive }.
 * results: [{ title, url, description, engine }] — de-duplicated by URL.
 */
export async function searchSearxng(config, { query, timeRange }) {
  const url = new URL(`${config.searxngUrl}/search`);
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  url.searchParams.set('categories', 'general');
  url.searchParams.set('language', config.searxngLanguage);
  url.searchParams.set('safesearch', '0');
  if (timeRange && TIME_RANGES.includes(timeRange)) url.searchParams.set('time_range', timeRange);

  let res;
  try {
    res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(config.searchTimeoutMs),
    });
  } catch (e) {
    const reason = e.name === 'TimeoutError' ? 'timed out' : `unreachable (${e.cause?.code || e.message})`;
    throw new SearchError(`Search backend ${reason} at ${config.searxngUrl}`);
  }
  if (res.status === 403) {
    throw new SearchError('Search backend rejected the request: enable "json" under search.formats in SearXNG settings');
  }
  if (!res.ok) throw new SearchError(`Search backend returned HTTP ${res.status}`);

  let data;
  try {
    data = await res.json();
  } catch {
    throw new SearchError('Search backend returned a non-JSON response');
  }

  const seen = new Set();
  const results = [];
  for (const r of Array.isArray(data.results) ? data.results : []) {
    if (!r || typeof r.url !== 'string' || !/^https?:\/\//i.test(r.url)) continue;
    const key = r.url.replace(/#.*$/, '').replace(/\/$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      title: String(r.title || r.url).trim(),
      url: r.url,
      description: String(r.content || '').trim(),
      engine: r.engine || (Array.isArray(r.engines) ? r.engines[0] : ''),
    });
  }
  const unresponsive = (Array.isArray(data.unresponsive_engines) ? data.unresponsive_engines : []).map((u) =>
    Array.isArray(u) ? `${u[0]} (${u[1]})` : String(u)
  );
  return { results, unresponsive };
}
