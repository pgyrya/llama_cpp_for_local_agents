export function truncate(text, max) {
  if (!max || text.length <= max) return text;
  return `${text.slice(0, max)}\n\n[Content truncated at ${max} characters]`;
}

export function formatSummaries(query, results, unresponsive) {
  let out = `Search summaries for "${query}" with ${results.length} results:\n\n`;
  results.forEach((r, i) => {
    out += `**${i + 1}. ${r.title}**\nURL: ${r.url}\nDescription: ${r.description}\n\n---\n\n`;
  });
  return out + noteUnresponsive(unresponsive);
}

export function formatFullSearch({ query, results, status, unresponsive }, maxLength) {
  let out = `Search completed for "${query}" with ${results.length} results:\n\n**Status:** ${status}\n\n`;
  results.forEach((r, i) => {
    out += `**${i + 1}. ${r.title}**\nURL: ${r.url}\nDescription: ${r.description}\n`;
    if (r.content) out += `\n**Full Content:**\n${truncate(r.content, maxLength)}\n`;
    else if (r.error) out += `\n**Content Extraction Failed:** ${r.error}\n`;
    out += '\n---\n\n';
  });
  return out + noteUnresponsive(unresponsive);
}

export function formatPage({ url, title, text }, maxLength) {
  const words = text.split(/\s+/).filter(Boolean).length;
  let out = `**Page Content from: ${url}**\n\n`;
  out += `**Title:** ${title || new URL(url).hostname}\n`;
  out += `**Word Count:** ${words}\n**Content Length:** ${text.length} characters\n\n`;
  return out + `**Content:**\n${truncate(text, maxLength)}`;
}

function noteUnresponsive(list) {
  return list && list.length ? `Note: some search engines did not respond: ${list.join(', ')}\n` : '';
}
