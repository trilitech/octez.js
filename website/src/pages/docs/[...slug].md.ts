import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection, type CollectionEntry } from 'astro:content';
import { cleanDocMarkdown } from '../../utils/clean-doc-markdown.mjs';

// The Markdown version of every docs page, at the page's URL plus `.md`
// (for example /docs/next/quick_start.md), for LLMs and other tools.
export const getStaticPaths = (async () => {
  const docs = await getCollection('docs');
  return docs.map((doc) => ({ params: { slug: doc.id }, props: { doc } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props, site }) => {
  const { doc } = props as { doc: CollectionEntry<'docs'> };
  const siteUrl = new URL(import.meta.env.BASE_URL, site).href.replace(/\/?$/, '/');
  const version = doc.id.split('/')[0];
  const markdown = cleanDocMarkdown(doc.body ?? '', { siteUrl, version, title: doc.data.title });
  return new Response(markdown, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
