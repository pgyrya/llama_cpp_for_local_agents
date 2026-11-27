import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';

import { fetchGuarded } from './http-fetch.mjs';

function decode(body, contentType) {
  let charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1];
  if (!charset) {
    // Sniff <meta charset> from the first KB.
    const head = body.subarray(0, 1024).toString('latin1');
    charset = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1];
  }
  try {
    return new TextDecoder(charset || 'utf-8').decode(body);
  } catch {
    return new TextDecoder('utf-8').decode(body);
  }
}

function tidy(text) {
  return text
    .replace(/\r/g, '')
    .replace(/[ \t\f\v ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Extract the readable main text and title from an HTML string. */
export function extractFromHtml(html, url) {
  const { document } = parseHTML(html);
  // linkedom throws on `document.title` when there is no root element (empty/garbage input).
  if (!document.documentElement) return { title: '', text: '', url };
  const pageTitle = document.querySelector('title')?.textContent?.trim() || '';

  let text = '';
  let title = pageTitle;
  try {
    // Readability mutates the DOM, so run it on the live document last-use.
    const article = new Readability(document, { charThreshold: 200 }).parse();
    if (article?.textContent) {
      text = tidy(article.textContent);
      title = article.title?.trim() || pageTitle;
    }
  } catch {
    // fall through to the plain-text fallback
  }

  if (text.length < 200) {
    // Readability gives up on non-article pages (docs, listings, forms).
    const { document: fresh } = parseHTML(html);
    for (const el of fresh.querySelectorAll('script, style, noscript, nav, footer, header, aside, svg, form, iframe')) {
      el.remove();
    }
    const fallback = tidy(fresh.body?.textContent || '');
    if (fallback.length > text.length) text = fallback;
  }
  return { title, text, url };
}

/**
 * Fetch a URL and return { url, title, text, truncatedDownload }.
 * Throws with a short, model-readable message on failure.
 */
export async function fetchPageText(rawUrl, config) {
  const res = await fetchGuarded(rawUrl, config);
  const type = res.contentType.toLowerCase().split(';')[0].trim();

  if (type === 'text/html' || type === 'application/xhtml+xml' || type === '') {
    const { title, text } = extractFromHtml(decode(res.body, res.contentType), res.url);
    if (!text) throw new Error('No readable text found (page may require JavaScript)');
    return { url: res.url, title, text, truncatedDownload: res.truncated };
  }
  if (type.startsWith('text/') || type === 'application/json' || type === 'application/xml') {
    return { url: res.url, title: '', text: tidy(decode(res.body, res.contentType)), truncatedDownload: res.truncated };
  }
  throw new Error(`Unsupported content type: ${type || 'unknown'} (only HTML and text are extracted)`);
}
