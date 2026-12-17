/**
 * Make GitHub's rendered issue body safe to drop into the sheet (#54).
 *
 * `bodyHTML` is GitHub's own render, already sanitised by GitHub — it never carries scripts or
 * styles. This strips them anyway, along with inline event handlers, because the cost is a regex
 * and the alternative is trusting a remote string with the page. It also sends every link out to a
 * new tab: following one in place would navigate away from the sheet you were reading.
 */
export function prepareBodyHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<style[\s\S]*?<\/style\s*>/gi, '')
    // Inside tags only — run over the whole string, this ate prose like "set online = true" and
    // `onclick="…"` shown in a code block, taking a closing `</code>` with it.
    .replace(/<[a-z][^>]*>/gi, (tag) =>
      tag.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, ''),
    )
    .replace(/<a\s/gi, '<a target="_blank" rel="noreferrer" ');
}
