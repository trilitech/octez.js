import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { DEFAULT_VERSION } from '../config/versions.mjs';
import { getAllDocSlugs } from '../config/docs-sidebar.mjs';
import { cleanDocMarkdown } from '../utils/clean-doc-markdown.mjs';

// The whole documentation of the default (released) version in one Markdown file, in sidebar
// order, for LLMs. /llms.txt is the index; each page is also served alone at <page URL>.md.
export const GET: APIRoute = async ({ site }) => {
  const siteUrl = new URL(import.meta.env.BASE_URL, site).href.replace(/\/?$/, '/');
  const docs = (await getCollection('docs')).filter((doc) =>
    doc.id.startsWith(`${DEFAULT_VERSION}/`)
  );
  const bySlug = new Map(docs.map((doc) => [doc.id.slice(DEFAULT_VERSION.length + 1), doc]));
  const sidebar = getAllDocSlugs().filter((slug: string) => bySlug.has(slug));
  const others = [...bySlug.keys()].filter((slug) => !sidebar.includes(slug)).sort();

  const pages = [...sidebar, ...others].map((slug) => {
    const doc = bySlug.get(slug)!;
    const markdown = cleanDocMarkdown(doc.body ?? '', {
      siteUrl,
      version: DEFAULT_VERSION,
      title: doc.data.title ?? slug,
    });
    // Each page keeps its own headings; its source URL follows its title.
    const source = `${siteUrl}docs/${DEFAULT_VERSION}/${slug}`;
    return markdown.replace(/^(# .*\n)/, `$1\nSource: ${source}\n`);
  });

  const header = `# octez.js documentation (version ${DEFAULT_VERSION}), full text

> octez.js is a TypeScript library suite for development on the Tezos blockchain.

This file contains every page of the octez.js documentation for version ${DEFAULT_VERSION}, in the
order of the site's sidebar. The index of the pages is ${siteUrl}llms.txt.
`;
  return new Response([header, ...pages].join('\n---\n\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
