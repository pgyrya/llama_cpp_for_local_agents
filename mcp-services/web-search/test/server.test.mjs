import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { createHttpServer } from '../src/server.mjs';
import { createGate, mapLimit } from '../src/tools.mjs';
import { listen, searxResult, startFakeSearxng, startFixtureSite, testConfig } from './helpers.mjs';

let site, searx, http, base, config, client;
const call = async (name, args) => {
  const r = await client.callTool({ name, arguments: args });
  return { isError: !!r.isError, text: r.content.map((c) => c.text).join('') };
};

describe('MCP server end-to-end (real protocol over HTTP, fake SearXNG + local site)', () => {
  before(async () => {
    site = await startFixtureSite();
    // 12 results: pages 1-3 fail to fetch (404), the rest are good.
    const results = [
      searxResult(1, site.url, { url: `${site.url}/404` }),
      searxResult(2, site.url, { url: `${site.url}/pdf` }),
      ...Array.from({ length: 10 }, (_, i) => searxResult(i + 3, site.url, { url: `${site.url}/ok${i + 3}` })),
    ];
    const allBad = [1, 2, 3, 4].map((i) => searxResult(i, site.url, { url: `${site.url}/${i % 2 ? '404' : 'pdf'}?n=${i}` }));
    searx = await startFakeSearxng((req, res) => {
      const q = new URL(req.url, 'http://x').searchParams.get('q');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (q === 'bad') return void res.end(JSON.stringify({ results: allBad }));
      if (q === 'none') return void res.end(JSON.stringify({ results: [], unresponsive_engines: [['brave', 'CAPTCHA']] }));
      res.end(JSON.stringify({ results, unresponsive_engines: [] }));
    });
    config = testConfig({ searxngUrl: searx.url });
    http = createHttpServer(config);
    base = await listen(http);
    client = new Client({ name: 'test', version: '0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  });
  after(async () => {
    await client.close().catch(() => {});
    http.closeAllConnections();
    await new Promise((r) => http.close(r));
    await searx.close();
    await site.close();
  });

  test('lists exactly the three tools with the expected parameters', async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), ['full-web-search', 'get-single-web-page-content', 'get-web-search-summaries']);
    const full = tools.find((t) => t.name === 'full-web-search');
    assert.deepEqual(Object.keys(full.inputSchema.properties).sort(), ['includeContent', 'limit', 'maxContentLength', 'query', 'timeRange']);
    assert.deepEqual(full.inputSchema.required, ['query']);
  });

  test('get-web-search-summaries: limit honoured, snippets only, no page fetched', async () => {
    const before = site.hits.length;
    const r = await call('get-web-search-summaries', { query: 'llamas', limit: 3 });
    assert.equal(r.isError, false);
    assert.match(r.text, /with 3 results/);
    assert.match(r.text, /Description: Snippet 3/);
    assert.doesNotMatch(r.text, /Snippet 4/);
    assert.equal(site.hits.length, before, 'summaries must not fetch pages');
  });

  test('full-web-search: dead pages are skipped in favour of spare candidates; content truncated', async () => {
    const r = await call('full-web-search', { query: 'llamas', limit: 2, maxContentLength: 300 });
    assert.equal(r.isError, false);
    assert.match(r.text, /with 2 results/);
    assert.match(r.text, /content extracted: 2; failed: 0/);
    assert.match(r.text, /\[Content truncated at 300 characters\]/);
    assert.match(r.text, /URL: .*\/ok3/);
  });

  test('full-web-search: when too few pages are fetchable, fills with snippet/error rows (never fewer than possible)', async () => {
    const r = await call('full-web-search', { query: 'bad', limit: 2 });
    assert.equal(r.isError, false);
    assert.match(r.text, /with 2 results/);
    assert.match(r.text, /content extracted: 0; failed: 2/);
    assert.match(r.text, /Content Extraction Failed:\*\* (HTTP 404|Unsupported content type)/);
    assert.match(r.text, /Description: Snippet/, 'snippet still returned for failed rows');
  });

  test('full-web-search: string-typed params from llama.cpp UI work; includeContent=false fetches nothing', async () => {
    const before = site.hits.length;
    const r = await call('full-web-search', { query: 'llamas', limit: '4', includeContent: 'false', maxContentLength: '0' });
    assert.equal(r.isError, false);
    assert.match(r.text, /with 4 results/);
    assert.match(r.text, /content not requested/);
    assert.equal(site.hits.length, before);
  });

  test('full-web-search: default content cap applies when maxContentLength omitted', async () => {
    const r = await call('full-web-search', { query: 'llamas', limit: 4 });
    for (const section of r.text.split('**Full Content:**').slice(1)) {
      assert.ok(section.split('\n---')[0].length <= config.defaultMaxContentLength + 100);
    }
  });

  test('full-web-search: timeRange forwarded to SearXNG', async () => {
    searx.requests.length = 0;
    await call('get-web-search-summaries', { query: 'news', timeRange: 'day' });
    assert.equal(searx.requests.at(-1).searchParams.get('time_range'), 'day');
  });

  test('no results: friendly message that names unresponsive engines (not an error)', async () => {
    const r = await call('get-web-search-summaries', { query: 'none' });
    assert.equal(r.isError, false);
    assert.match(r.text, /No results found for "none"/);
    assert.match(r.text, /brave \(CAPTCHA\)/);
  });

  test('get-single-web-page-content: extracts, reports title/word count, honours maxContentLength', async () => {
    const r = await call('get-single-web-page-content', { url: `${site.url}/article`, maxContentLength: 100 });
    assert.equal(r.isError, false);
    assert.match(r.text, /\*\*Title:\*\* Llamas Explained/);
    assert.match(r.text, /Word Count:/);
    assert.match(r.text, /\[Content truncated at 100 characters\]/);
    const full = await call('get-single-web-page-content', { url: `${site.url}/article`, maxContentLength: 0 });
    assert.match(full.text, /UNIQUE_ARTICLE_MARKER/);
  });

  test('invalid input yields isError results with a clear message, never a protocol failure', async () => {
    assert.match((await call('full-web-search', { query: '   ' })).text, /query is required/);
    assert.match((await call('full-web-search', { query: 'x', limit: 99 })).text, /Invalid limit/);
    assert.match((await call('full-web-search', { query: 'x', includeContent: 'maybe' })).text, /boolean/);
    assert.match((await call('get-single-web-page-content', { url: 'not a url' })).text, /valid absolute URL/);
    const bad = await call('get-single-web-page-content', { url: `${site.url}/404` });
    assert.equal(bad.isError, true);
    assert.match(bad.text, /HTTP 404/);
    const pdf = await call('get-single-web-page-content', { url: `${site.url}/pdf` });
    assert.match(pdf.text, /Unsupported content type/);
  });

  test('SSRF: with the guard on, the server refuses to fetch private URLs end-to-end', async () => {
    const guarded = createHttpServer(testConfig({ searxngUrl: searx.url, allowPrivateUrls: false }));
    const gbase = await listen(guarded);
    const c = new Client({ name: 't', version: '0' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${gbase}/mcp`)));
    try {
      const before = site.hits.length;
      const r = await c.callTool({ name: 'get-single-web-page-content', arguments: { url: `${site.url}/article` } });
      assert.equal(r.isError, true);
      assert.match(r.content[0].text, /private address/);
      assert.equal(site.hits.length, before);
    } finally {
      await c.close().catch(() => {});
      guarded.closeAllConnections();
      await new Promise((r) => guarded.close(r));
    }
  });

  test('search backend down: tool returns a clear isError message', async () => {
    const dead = createHttpServer(testConfig({ searxngUrl: 'http://127.0.0.1:1' }));
    const dbase = await listen(dead);
    const c = new Client({ name: 't', version: '0' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${dbase}/mcp`)));
    try {
      const r = await c.callTool({ name: 'full-web-search', arguments: { query: 'x' } });
      assert.equal(r.isError, true);
      assert.match(r.content[0].text, /Search backend unreachable/);
    } finally {
      await c.close().catch(() => {});
      dead.closeAllConnections();
      await new Promise((r) => dead.close(r));
    }
  });

  test('HTTP layer: health, CORS preflight, 404, unknown session, missing session, bad JSON', async () => {
    assert.deepEqual(Object.keys(await (await fetch(`${base}/health`)).json()), ['ok', 'sessions']);
    const pre = await fetch(`${base}/mcp`, { method: 'OPTIONS' });
    assert.equal(pre.status, 204);
    assert.match(pre.headers.get('access-control-allow-headers'), /Mcp-Session-Id/);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
    const post = (headers, body) => fetch(`${base}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body });
    assert.equal((await post({ 'Mcp-Session-Id': 'bogus' }, '{}')).status, 404);
    assert.equal((await post({}, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))).status, 400);
    assert.equal((await post({}, '{not json')).status, 400);
    assert.equal((await fetch(`${base}/mcp`)).status, 400);
  });

  test('sessions are closed on client disconnect (DELETE) and do not leak', async () => {
    const c = new Client({ name: 't', version: '0' });
    const t = new StreamableHTTPClientTransport(new URL(`${base}/mcp`));
    await c.connect(t);
    const during = (await (await fetch(`${base}/health`)).json()).sessions;
    await t.terminateSession();
    await c.close().catch(() => {});
    await new Promise((r) => setTimeout(r, 50));
    const after = (await (await fetch(`${base}/health`)).json()).sessions;
    assert.equal(after, during - 1);
  });

  test('idle sessions are reaped', async () => {
    const short = createHttpServer(testConfig({ searxngUrl: searx.url, sessionIdleMs: 1000 }));
    const sbase = await listen(short);
    const c = new Client({ name: 't', version: '0' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${sbase}/mcp`)));
    try {
      assert.equal((await (await fetch(`${sbase}/health`)).json()).sessions, 1);
      await new Promise((r) => setTimeout(r, 2600));
      assert.equal((await (await fetch(`${sbase}/health`)).json()).sessions, 0);
    } finally {
      short.closeAllConnections();
      await new Promise((r) => short.close(r));
    }
  });
});

describe('concurrency primitives', () => {
  test('mapLimit never exceeds the limit and preserves order', async () => {
    let active = 0, peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      return n * 2;
    });
    assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14]);
    assert.equal(peak, 3);
  });

  test('createGate caps in-flight work across independent callers, even when tasks throw', async () => {
    const gate = createGate(2);
    let active = 0, peak = 0;
    const task = (fail) => gate(async () => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      if (fail) throw new Error('boom');
    });
    const settled = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => task(i % 3 === 0)));
    assert.equal(peak, 2);
    assert.equal(settled.filter((s) => s.status === 'rejected').length, 4);
    await task(false); // gate still usable afterwards
  });
});
