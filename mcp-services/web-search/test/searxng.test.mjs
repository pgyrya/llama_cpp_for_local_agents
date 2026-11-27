import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SearchError, searchSearxng } from '../src/searxng.mjs';
import { searxResult, startFakeSearxng, testConfig } from './helpers.mjs';

test('sends q/format/language/time_range and maps results', async () => {
  const fake = await startFakeSearxng({ results: [searxResult(1, 'http://a.test'), searxResult(2, 'http://b.test')], unresponsive_engines: [['brave', 'CAPTCHA'], ['google', 'timeout']] });
  try {
    const out = await searchSearxng(testConfig({ searxngUrl: fake.url, searxngLanguage: 'en' }), { query: 'recent AI news', timeRange: 'week' });
    const q = fake.requests[0].searchParams;
    assert.equal(q.get('q'), 'recent AI news');
    assert.equal(q.get('format'), 'json');
    assert.equal(q.get('language'), 'en');
    assert.equal(q.get('time_range'), 'week');
    assert.deepEqual(out.results[0], { title: 'Result 1', url: 'http://a.test/page1', description: 'Snippet 1', engine: 'fake' });
    assert.deepEqual(out.unresponsive, ['brave (CAPTCHA)', 'google (timeout)']);
  } finally {
    await fake.close();
  }
});

test('ignores invalid time_range; de-duplicates URLs; drops non-http and url-less rows', async () => {
  const fake = await startFakeSearxng({
    results: [
      searxResult(1, 'http://a.test'),
      { title: 'dup', url: 'http://a.test/page1/', content: '' },
      { title: 'dup2', url: 'http://a.test/page1#frag', content: '' },
      { title: 'js', url: 'javascript:alert(1)' },
      { title: 'nourl' },
      null,
      searxResult(2, 'http://b.test'),
    ],
  });
  try {
    const out = await searchSearxng(testConfig({ searxngUrl: fake.url }), { query: 'x', timeRange: 'bogus' });
    assert.equal(fake.requests[0].searchParams.has('time_range'), false);
    assert.deepEqual(out.results.map((r) => r.url), ['http://a.test/page1', 'http://b.test/page2']);
  } finally {
    await fake.close();
  }
});

test('error mapping: down, 403 (json disabled), 500, non-JSON, timeout', async () => {
  await assert.rejects(searchSearxng(testConfig({ searxngUrl: 'http://127.0.0.1:1' }), { query: 'x' }), (e) => e instanceof SearchError && /unreachable/.test(e.message));
  for (const [status, body, re] of [[403, '', /enable "json"/], [500, '', /HTTP 500/], [200, '<html>', /non-JSON/]]) {
    const fake = await startFakeSearxng((req, res) => { res.writeHead(status); res.end(body); });
    try {
      await assert.rejects(searchSearxng(testConfig({ searxngUrl: fake.url }), { query: 'x' }), re);
    } finally {
      await fake.close();
    }
  }
  const slow = await startFakeSearxng(() => {});
  try {
    await assert.rejects(searchSearxng(testConfig({ searxngUrl: slow.url, searchTimeoutMs: 300 }), { query: 'x' }), /timed out/);
  } finally {
    await slow.close();
  }
});

test('empty / malformed payloads yield an empty result list, not a crash', async () => {
  for (const payload of [{}, { results: null }, { results: 'x' }]) {
    const fake = await startFakeSearxng(payload);
    try {
      assert.deepEqual((await searchSearxng(testConfig({ searxngUrl: fake.url }), { query: 'x' })).results, []);
    } finally {
      await fake.close();
    }
  }
});
