import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';

import { assertAllowedHost, guardedLookup } from './ssrf.mjs';

/**
 * Minimal, guarded GET: manual redirects (each hop re-validated), hard
 * timeout, response-size cap, gzip/deflate/br decoding. Built on node:http(s)
 * rather than fetch() so the address check can live in the socket `lookup`.
 */
export function fetchGuarded(rawUrl, config, { accept = 'text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.5' } = {}) {
  const deadline = Date.now() + config.fetchTimeoutMs;
  return follow(new URL(rawUrl), 0);

  function follow(url, hops) {
    return new Promise((resolve, reject) => {
      try {
        assertAllowedHost(url, config.allowPrivateUrls);
      } catch (e) {
        return reject(e);
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) return reject(new Error('Timed out'));

      const lib = url.protocol === 'https:' ? https : http;
      const req = lib.request(
        url,
        {
          method: 'GET',
          lookup: guardedLookup(config.allowPrivateUrls),
          headers: {
            'User-Agent': config.userAgent,
            Accept: accept,
            'Accept-Language': 'en-US,en;q=0.8',
            'Accept-Encoding': 'gzip, deflate, br',
          },
        },
        (res) => {
          const status = res.statusCode || 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            if (hops >= config.maxRedirects) return reject(new Error('Too many redirects'));
            let next;
            try {
              next = new URL(res.headers.location, url);
            } catch {
              return reject(new Error('Invalid redirect location'));
            }
            return follow(next, hops + 1).then(resolve, reject);
          }
          if (status < 200 || status >= 300) {
            res.resume();
            return reject(new Error(`HTTP ${status}`));
          }

          const encoding = String(res.headers['content-encoding'] || '').toLowerCase();
          let stream = res;
          if (encoding === 'gzip' || encoding === 'x-gzip') stream = res.pipe(zlib.createGunzip());
          else if (encoding === 'deflate') stream = res.pipe(zlib.createInflate());
          else if (encoding === 'br') stream = res.pipe(zlib.createBrotliDecompress());

          const chunks = [];
          let size = 0;
          let truncated = false;
          const finish = () =>
            resolve({
              url: url.toString(),
              status,
              contentType: String(res.headers['content-type'] || ''),
              body: Buffer.concat(chunks),
              truncated,
            });
          stream.on('data', (chunk) => {
            size += chunk.length;
            if (size > config.maxPageBytes) {
              // Keep what fits; a truncated HTML page is still extractable.
              truncated = true;
              chunks.push(chunk.subarray(0, chunk.length - (size - config.maxPageBytes)));
              req.destroy();
              finish();
              return;
            }
            chunks.push(chunk);
          });
          stream.on('end', finish);
          stream.on('error', (e) => (truncated ? undefined : reject(e)));
        }
      );
      req.setTimeout(remaining, () => req.destroy(new Error('Timed out')));
      // Overall deadline, not just socket idle time (guards slow-drip servers).
      const timer = setTimeout(() => req.destroy(new Error('Timed out')), remaining);
      req.on('close', () => clearTimeout(timer));
      req.on('error', (e) => reject(e));
      req.end();
    });
  }
}
