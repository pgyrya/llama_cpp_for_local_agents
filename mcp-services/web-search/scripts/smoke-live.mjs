#!/usr/bin/env node
// Live smoke test against a RUNNING stack (real SearXNG, real internet).
// Not part of `npm test` (which is hermetic). Usage:
//   node scripts/smoke-live.mjs [mcp-url] [--repeat N]
// Keeps traffic low on purpose: a handful of queries, sequential, spaced out.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const args = process.argv.slice(2);
const url = args.find((a) => a.startsWith('http')) || 'http://127.0.0.1:5005/mcp';
const repeat = Number(args[args.indexOf('--repeat') + 1]) || 1;
const QUERIES = ['recent artificial intelligence news breakthroughs', 'python asyncio tutorial', 'llama.cpp server flags', 'Cornell University founding year'];

const client = new Client({ name: 'smoke', version: '0' });
await client.connect(new StreamableHTTPClientTransport(new URL(url)));
const call = async (name, a) => {
  const t = Date.now();
  const r = await client.callTool({ name, arguments: a });
  return { ms: Date.now() - t, isError: !!r.isError, text: r.content[0].text };
};

let failures = 0;
const check = (ok, msg) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); };

for (let round = 0; round < repeat; round++) {
  for (const q of QUERIES) {
    const s = await call('get-web-search-summaries', { query: q, limit: 5 });
    const n = (s.text.match(/^\*\*\d+\./gm) || []).length;
    check(!s.isError && n >= 3, `summaries "${q}" -> ${n} results in ${s.ms} ms`);
    await new Promise((r) => setTimeout(r, 1500));
  }
}

const f = await call('full-web-search', { query: QUERIES[1], limit: 3, maxContentLength: 1500 });
const extracted = Number(/content extracted: (\d+)/.exec(f.text)?.[1] ?? 0);
check(!f.isError && extracted >= 2, `full-web-search -> extracted ${extracted}/3 pages in ${f.ms} ms`);

const p = await call('get-single-web-page-content', { url: 'https://en.wikipedia.org/wiki/Llama', maxContentLength: 1000 });
check(!p.isError && /llama/i.test(p.text), `single page (wikipedia) in ${p.ms} ms`);

const blocked = await call('get-single-web-page-content', { url: 'http://127.0.0.1:41980/health' });
check(blocked.isError && /private address/.test(blocked.text), 'SSRF guard refuses http://127.0.0.1:41980 (llama server)');
const meta = await call('get-single-web-page-content', { url: 'http://169.254.169.254/latest/meta-data/' });
check(meta.isError && /private address/.test(meta.text), 'SSRF guard refuses cloud metadata address');

await client.close();
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
