import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { sidebarConfig, getAllDocSlugs } from "../config/docs-sidebar.mjs";
import { DEFAULT_VERSION } from "../config/versions.mjs";

const __filename = url.fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const projectRoot = path.resolve(__dirname, "..");
const docsRoot = path.join(projectRoot, "content", "docs", "next");
const defaultRoot = path.join(projectRoot, "content", "docs", DEFAULT_VERSION);
const outputPath = path.join(projectRoot, "..", "public", "llms.txt");

// Same defaults as astro.config.mjs (site URL and base path)
const basePath = process.env.BASE_PATH || "/";
const siteUrl = new URL(
  basePath.endsWith("/") ? basePath : `${basePath}/`,
  process.env.SITE_URL || "https://octez-js.tezos.com"
).href;

// Extract title from MDX frontmatter
function extractTitle(content) {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!match) return null;

  const frontmatter = match[1];
  const titleMatch = frontmatter.match(/^title:\s*(.+)$/m);
  if (!titleMatch) return null;

  return titleMatch[1].replace(/^["']|["']$/g, "").trim();
}

function generateLlmsTxt() {
  // Read all mdx files and build doc info map
  const files = fs.readdirSync(docsRoot).filter((f) => f.endsWith(".mdx"));
  const docInfo = new Map();

  for (const file of files) {
    const slug = file.replace(".mdx", "");
    const content = fs.readFileSync(path.join(docsRoot, file), "utf-8");
    const title = extractTitle(content) || slug;
    docInfo.set(slug, { slug, title, file });
  }

  // Track which docs are in the sidebar
  const sidebarSlugs = new Set(getAllDocSlugs());

  // Find docs not in sidebar
  const uncategorized = [...docInfo.keys()].filter(
    (slug) => !sidebarSlugs.has(slug)
  );

  // Links go to the Markdown version of the page (<page URL>.md), in the default (released)
  // version when the page exists there, else in `next`.
  const pageVersion = (slug) =>
    fs.existsSync(path.join(defaultRoot, `${slug}.mdx`)) ||
    fs.existsSync(path.join(defaultRoot, `${slug}.md`))
      ? DEFAULT_VERSION
      : "next";
  const link = (slug) => {
    const version = pageVersion(slug);
    // The title of the linked version of the page
    const file = ["mdx", "md"]
      .map((ext) => path.join(version === "next" ? docsRoot : defaultRoot, `${slug}.${ext}`))
      .find((f) => fs.existsSync(f));
    const title = extractTitle(fs.readFileSync(file, "utf-8")) || slug;
    const note = version === "next" ? ": unreleased, documents the next version" : "";
    return `- [${title}](${siteUrl}docs/${version}/${slug}.md)${note}\n`;
  };

  // Format: https://llmstxt.org (title, summary, details, then sections of links)
  let output = `# octez.js

> octez.js is a TypeScript library suite for development on the Tezos blockchain: reading chain
> data, preparing, signing and sending operations, calling smart contracts, and connecting dApps
> to wallets. Its packages are published on npm under \`@tezos-x/octez.js\` and
> \`@tezos-x/octez.js-*\`.

The documentation is at ${siteUrl}docs. Each page is versioned:
\`/docs/{version}/{page}\`. The default version is \`${DEFAULT_VERSION}\`; \`next\` documents the unreleased version.

Every page is also available as Markdown: append \`.md\` to its URL (for example
${siteUrl}docs/${DEFAULT_VERSION}/quick_start.md). The whole documentation of version
\`${DEFAULT_VERSION}\` is in one file: ${siteUrl}llms-full.txt.

`;

  // One section per sidebar category
  for (const category of sidebarConfig) {
    let section = "";
    for (const item of category.items) {
      const slugs = typeof item === "string" ? [item] : item.items ?? [];
      for (const slug of slugs) {
        if (docInfo.has(slug)) section += link(slug);
      }
    }
    if (section) output += `## ${category.name}\n\n${section}\n`;
  }

  output += `## API reference

- [TypeDoc API reference](${siteUrl}typedoc): the reference of every exported symbol

## Optional

`;
  for (const slug of uncategorized.sort()) {
    output += link(slug);
  }
  output += `- [Source code](https://github.com/trilitech/octez.js)
- [npm package](https://www.npmjs.com/package/@tezos-x/octez.js)
`;

  // Write output
  fs.writeFileSync(outputPath, output);
  console.log(`Generated ${outputPath}`);
  console.log(`Total docs: ${docInfo.size}`);

  if (uncategorized.length > 0) {
    console.log("");
    console.log("\x1b[43m\x1b[30m\x1b[1m ⚠️  WARNING \x1b[0m");
    console.log("\x1b[33m\x1b[1m┌─────────────────────────────────────────────────────────────┐\x1b[0m");
    console.log("\x1b[33m\x1b[1m│  The following docs are NOT in the sidebar configuration:   │\x1b[0m");
    console.log("\x1b[33m\x1b[1m└─────────────────────────────────────────────────────────────┘\x1b[0m");
    for (const slug of uncategorized) {
      console.log(`\x1b[33m   • ${slug}\x1b[0m`);
    }
    console.log("");
    console.log("\x1b[36m   Add them to: src/config/docs-sidebar.mjs\x1b[0m");
    console.log("");
  }
}

generateLlmsTxt();
