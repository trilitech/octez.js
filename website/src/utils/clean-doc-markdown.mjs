/**
 * Turn the MDX source of a docs page into plain Markdown, for the `.md` page endpoints and
 * `llms-full.txt`.
 *
 * - The frontmatter becomes a `# Title` heading.
 * - MDX `import`/`export` statements and the `<Tabs>` wrappers are removed; each `<TabItem>`
 *   becomes a bold line with its label, so the code of every tab is kept.
 * - Other JSX component tags (such as `<SimpleCodeRunner />`) are removed.
 * - `:::note` style directives become blockquotes.
 * - Links to other docs pages become absolute links to their Markdown version.
 *
 * Fenced code blocks are copied unchanged.
 */

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|\\{["']([^"']*)["']\\})`));
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
};

/** Split `---` frontmatter from the body and read its title. */
export function splitFrontmatter(source) {
  const m = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { title: undefined, body: source };
  const t = m[1].match(/^title:\s*(.+)$/m);
  const title = t ? t[1].trim().replace(/^["']|["']$/g, '') : undefined;
  return { title, body: source.slice(m[0].length) };
}

/**
 * @param {string} source MDX source of the page, frontmatter included
 * @param {{ siteUrl: string, version: string, title?: string }} options `siteUrl` ends with a
 *   slash and includes the base path (for example `https://octez-js.tezos.com/`)
 */
export function cleanDocMarkdown(source, { siteUrl, version, title }) {
  const { title: fmTitle, body } = splitFrontmatter(source);
  const docUrl = (page) => `${siteUrl}docs/${page}`;

  const rewriteUrl = (url) => {
    if (url === '' || url.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')) {
      return url;
    }
    const [path, hash = ''] = url.split(/(?=#)/);
    if (path.startsWith('/')) {
      const docPage = path.match(/^\/docs\/([^/]+\/[^/.]+)$/);
      return docPage ? `${docUrl(docPage[1])}.md${hash}` : `${siteUrl}${path.slice(1)}${hash}`;
    }
    if (path.startsWith('./') || path.startsWith('../') || path.includes('.')) return url;
    return `${docUrl(`${version}/${path}`)}.md${hash}`;
  };
  const rewriteLinks = (line) =>
    line
      .replace(/(\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (_, a, url, b) => a + rewriteUrl(url) + b)
      // A link reference definition: `[label]: url` or `[label]: url "title"`, nothing else
      .replace(/^(\s*\[[^\]]+\]:\s*)(\S+)(\s+"[^"]*")?\s*$/, (_, a, url, t = '') => a + rewriteUrl(url) + t);

  const out = [];
  const lines = body.split(/\r?\n/);
  let fence = null; // the opening fence of the code block we are in
  let callout = false;
  let pendingTag = null; // a JSX tag spanning several lines

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (fence) {
      out.push(callout ? `> ${line}` : line);
      if (trimmed.startsWith(fence) && trimmed.replace(/[`~]/g, '') === '') fence = null;
      continue;
    }
    if (pendingTag !== null) {
      pendingTag += ` ${trimmed}`;
      if (!trimmed.endsWith('>')) continue;
      emitTag(pendingTag);
      pendingTag = null;
      continue;
    }
    const open = trimmed.match(/^(`{3,}|~{3,})/);
    if (open) {
      fence = open[1];
      out.push(callout ? `> ${line}` : line);
      continue;
    }
    if (/^(import|export)\s/.test(line)) {
      // MDX ESM statement, possibly over several lines
      while (i < lines.length - 1 && !/;\s*$|from\s+['"][^'"]+['"]\s*;?\s*$/.test(lines[i])) i++;
      continue;
    }
    const directive = trimmed.match(/^:::\s*(\w+)?\s*(.*)$/);
    if (directive) {
      if (callout && !directive[1]) {
        callout = false;
      } else if (directive[1]) {
        callout = true;
        const kind = directive[1][0].toUpperCase() + directive[1].slice(1);
        out.push(`> **${directive[2] || kind}**`, '>');
      }
      continue;
    }
    if (/^<\/?[A-Z][\w.]*/.test(trimmed)) {
      if (!trimmed.endsWith('>')) {
        pendingTag = trimmed;
        continue;
      }
      emitTag(trimmed);
      continue;
    }
    const text = rewriteLinks(line);
    out.push(callout ? (text ? `> ${text}` : '>') : text);
  }

  function emitTag(tag) {
    if (/^<TabItem\b/.test(tag)) {
      const label = attr(tag, 'label') ?? attr(tag, 'value');
      if (label) out.push('', `**${label}**`, '');
    }
    // Every other component tag (Tabs wrappers, closing tags, widgets) is dropped.
  }

  const heading = title ?? fmTitle;
  const text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return `${heading ? `# ${heading}\n\n` : ''}${text}\n`;
}
