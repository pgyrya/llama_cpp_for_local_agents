import assert from 'node:assert/strict';
import { test } from 'node:test';

import { extractFromHtml, fetchPageText } from '../src/extract.mjs';
import { ARTICLE_HTML, startFixtureSite, testConfig } from './helpers.mjs';

test('extractFromHtml keeps article text and drops nav/footer/script noise', () => {
  const { title, text } = extractFromHtml(ARTICLE_HTML, 'http://x/');
  assert.match(title, /Llamas Explained/);
  assert.match(text, /UNIQUE_ARTICLE_MARKER/);
  for (const noise of ['NAVIGATION_NOISE', 'FOOTER_NOISE', 'SCRIPT_NOISE']) assert.doesNotMatch(text, new RegExp(noise));
  assert.doesNotMatch(text, /\n{3,}/);
});

test('extractFromHtml falls back to body text for non-article pages', () => {
  const { text } = extractFromHtml('<html><body><ul><li>alpha</li><li>beta</li></ul></body></html>', 'http://x/');
  assert.match(text, /alpha/);
  assert.match(text, /beta/);
});

test('extractFromHtml tolerates garbage input without throwing', () => {
  assert.doesNotThrow(() => extractFromHtml('<<<not html&&&', 'http://x/'));
  assert.doesNotThrow(() => extractFromHtml('', 'http://x/'));
});

test('fetchPageText: html, gzip, brotli, redirect, latin1 charset, plain text', async () => {
  const site = await startFixtureSite();
  const cfg = testConfig();
  try {
    for (const path of ['/article', '/gzip', '/brotli', '/redirect']) {
      const page = await fetchPageText(site.url + path, cfg);
      assert.match(page.text, /UNIQUE_ARTICLE_MARKER/, path);
    }
    assert.match((await fetchPageText(site.url + '/redirect', cfg)).url, /\/article$/, 'reports final URL');
    assert.match((await fetchPageText(site.url + '/latin1', cfg)).text, /café/);
    assert.equal((await fetchPageText(site.url + '/text', cfg)).text, 'plain text body');
  } finally {
    await site.close();
  }
});

test('fetchPageText: failure modes give short, model-readable errors', async () => {
  const site = await startFixtureSite();
  const cfg = testConfig({ fetchTimeoutMs: 600, maxRedirects: 3 });
  try {
    await assert.rejects(fetchPageText(site.url + '/404', cfg), /HTTP 404/);
    await assert.rejects(fetchPageText(site.url + '/pdf', cfg), /Unsupported content type: application\/pdf/);
    await assert.rejects(fetchPageText(site.url + '/loop', cfg), /Too many redirects/);
    await assert.rejects(fetchPageText(site.url + '/empty', cfg), /No readable text/);
    await assert.rejects(fetchPageText(site.url + '/js-only', cfg), /No readable text|JavaScript/);
    await assert.rejects(fetchPageText(site.url + '/slow', cfg), /Timed out/);
    await assert.rejects(fetchPageText(site.url + '/drip', cfg), /Timed out/, 'slow-drip must hit the overall deadline');
    await assert.rejects(fetchPageText('http://127.0.0.1:1/', cfg), /ECONNREFUSED/);
  } finally {
    await site.close();
  }
});

test('fetchPageText: oversized pages are capped, not rejected, and memory-bounded', async () => {
  const site = await startFixtureSite();
  try {
    const cfg = testConfig({ maxPageBytes: 100_000 });
    const page = await fetchPageText(site.url + '/huge', cfg);
    assert.equal(page.truncatedDownload, true);
    assert.ok(page.text.length > 1000 && page.text.length <= 100_000);
  } finally {
    await site.close();
  }
});
