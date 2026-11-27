import { createServer } from 'node:http';
import zlib from 'node:zlib';

import { loadConfig } from '../src/config.mjs';

export function testConfig(overrides = {}) {
  return { ...loadConfig(), allowPrivateUrls: true, fetchTimeoutMs: 2000, searchTimeoutMs: 2000, ...overrides };
}

export function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
}

export const ARTICLE_HTML = `<!doctype html><html><head><title>Llamas Explained</title></head><body>
<nav>Home | About | Contact NAVIGATION_NOISE</nav>
<article><h1>Llamas Explained</h1>
${'<p>Llamas are domesticated South American camelids widely used as meat and pack animals. </p>'.repeat(8)}
<p>UNIQUE_ARTICLE_MARKER ends here.</p></article>
<footer>FOOTER_NOISE</footer><script>var x = "SCRIPT_NOISE";</script></body></html>`;

/** Local "internet": pages exercising extraction and fetch edge cases. */
export async function startFixtureSite() {
  const hits = [];
  const server = createServer((req, res) => {
    hits.push(req.url);
    const send = (status, type, body, headers = {}) => {
      res.writeHead(status, { 'Content-Type': type, ...headers });
      res.end(body);
    };
    switch (new URL(req.url, "http://x").pathname) {
      case '/article': return send(200, 'text/html; charset=utf-8', ARTICLE_HTML);
      case '/gzip': return send(200, 'text/html', zlib.gzipSync(ARTICLE_HTML), { 'Content-Encoding': 'gzip' });
      case '/brotli': return send(200, 'text/html', zlib.brotliCompressSync(ARTICLE_HTML), { 'Content-Encoding': 'br' });
      case '/latin1': return send(200, 'text/html; charset=iso-8859-1', Buffer.from(`<html><body><article>${'caf\xe9 '.repeat(80)}</article></body></html>`, 'latin1'));
      case '/text': return send(200, 'text/plain', 'plain text body');
      case '/pdf': return send(200, 'application/pdf', '%PDF-1.4');
      case '/404': return send(404, 'text/plain', 'nope');
      case '/redirect': return send(302, 'text/plain', '', { Location: '/article' });
      case '/loop': return send(302, 'text/plain', '', { Location: '/loop' });
      case '/empty': return send(200, 'text/html', '<html><body></body></html>');
      case '/js-only': return send(200, 'text/html', '<html><body><div id="app"></div><script>render()</script></body></html>');
      case '/nonarticle': return send(200, 'text/html', '<html><head><title>Docs</title></head><body><ul><li>alpha</li><li>beta</li></ul></body></html>');
      case '/huge': return send(200, 'text/html', `<html><body><article>${'<p>filler paragraph text content here. </p>'.repeat(200000)}</article></body></html>`);
      case '/slow': return void setTimeout(() => send(200, 'text/html', ARTICLE_HTML), 5000).unref();
      case '/drip': {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        const t = setInterval(() => res.write('<p>x</p>'), 200);
        res.on('close', () => clearInterval(t));
        return;
      }
      default: return send(200, 'text/html', ARTICLE_HTML.replace('Llamas Explained', `Page ${req.url}`));
    }
  });
  const url = await listen(server);
  return { url, hits, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

/** Fake SearXNG: records requests, serves a canned JSON payload. */
export async function startFakeSearxng(handlerOrPayload) {
  const requests = [];
  const server = createServer((req, res) => {
    requests.push(new URL(req.url, 'http://x'));
    if (typeof handlerOrPayload === 'function') return handlerOrPayload(req, res);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(handlerOrPayload));
  });
  const url = await listen(server);
  return { url, requests, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

export function searxResult(i, base = '', extra = {}) {
  return { title: `Result ${i}`, url: `${base}/page${i}`, content: `Snippet ${i}`, engine: 'fake', ...extra };
}
