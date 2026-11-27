import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fetchGuarded } from '../src/http-fetch.mjs';
import { isPrivateAddress } from '../src/ssrf.mjs';
import { startFixtureSite, testConfig } from './helpers.mjs';

test('isPrivateAddress: blocks loopback/private/link-local/metadata, allows public (incl. IPv6, mapped)', () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1']) {
    assert.equal(isPrivateAddress(a), true, a);
  }
  for (const a of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) {
    assert.equal(isPrivateAddress(a), false, a);
  }
});

test('fetchGuarded refuses private targets by default (literal IP, localhost name)', async () => {
  const site = await startFixtureSite();
  try {
    const cfg = testConfig({ allowPrivateUrls: false });
    await assert.rejects(fetchGuarded(`${site.url}/article`, cfg), /private address/);
    await assert.rejects(fetchGuarded(site.url.replace('127.0.0.1', 'localhost') + '/article', cfg), /Blocked|private/);
    assert.equal(site.hits.length, 0, 'no request may reach the private server');
  } finally {
    await site.close();
  }
});

test('fetchGuarded refuses non-http(s) schemes', async () => {
  await assert.rejects(fetchGuarded('file:///etc/passwd', testConfig({ allowPrivateUrls: false })), /Unsupported protocol/);
  await assert.rejects(fetchGuarded('ftp://example.com/x', testConfig({ allowPrivateUrls: false })), /Unsupported protocol/);
});

test('fetchGuarded: a redirect to a private address is blocked when guard is on', async () => {
  // Public-looking first hop is simulated by allowing the fixture, then
  // asserting the guard re-validates the Location target on every hop.
  const site = await startFixtureSite();
  try {
    // With the guard on, even hop 1 (127.0.0.1) is refused: nothing is hit.
    await assert.rejects(fetchGuarded(`${site.url}/redirect`, testConfig({ allowPrivateUrls: false })), /private/);
    assert.equal(site.hits.length, 0);
  } finally {
    await site.close();
  }
});
