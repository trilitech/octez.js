#!/usr/bin/env node

// Local check of the account terminology in the docs (see CLAUDE.md, "Account terminology in
// documentation"): write "user account", not "implicit account", and "smart contract", not
// "originated account". Run it by hand with `npm run check:terminology`; it is not part of CI.
//
// Scanned: the website pages under docs/next/, the README files, CHANGES.md, and the comments of
// the package sources (TypeDoc). A gloss such as "(sometimes called implicit account)" and a term
// written between quotes or backticks (a mention of the term itself) are allowed.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');

// One term, possibly split over two lines by the 100-column wrapping.
const TERMS = /\b(implicit|originated)(?:[ \t]+|[ \t]*\n[ \t]*)accounts?\b/gi;
const GLOSS = /sometimes called\s+(an?\s+)?$/i;
const QUOTES = new Set(['"', '`', "'"]);
const REPLACEMENTS = { implicit: 'user account', originated: 'smart contract' };

const DOC_FILE = /^(CHANGES\.md|README\.md|packages\/[^/]+\/README\.md|website\/src\/content\/docs\/next\/.+\.mdx?)$/;
const SOURCE_FILE = /^packages\/[^/]+\/src\/.+\.ts$/;
const COMMENT_MARKER = /^(\s*)(\/\*\*?|\*|\/\/)/;

function isScanned(file) {
  return DOC_FILE.test(file) || SOURCE_FILE.test(file);
}

// Keeps only the comment text of a source file: code lines and comment markers become spaces,
// so that offsets do not change and a term split over two comment lines still matches.
function commentText(text) {
  return text
    .split('\n')
    .map((line) => {
      const marker = line.match(COMMENT_MARKER);
      if (!marker) {
        return ' '.repeat(line.length);
      }
      return ' '.repeat(marker[0].length) + line.slice(marker[0].length);
    })
    .join('\n');
}

// Returns the hits of one file as { line, column, text, suggestion }.
function scanText(file, text) {
  const scanned = SOURCE_FILE.test(file) ? commentText(text) : text;
  const hits = [];
  for (const match of scanned.matchAll(TERMS)) {
    const before = scanned[match.index - 1];
    const after = scanned[match.index + match[0].length];
    if (GLOSS.test(scanned.slice(0, match.index)) || (QUOTES.has(before) && before === after)) {
      continue;
    }
    const lineStart = scanned.lastIndexOf('\n', match.index - 1) + 1;
    hits.push({
      line: scanned.slice(0, match.index).split('\n').length,
      column: match.index - lineStart + 1,
      text: match[0].replace(/\s+/g, ' '),
      suggestion: REPLACEMENTS[match[1].toLowerCase()],
    });
  }
  return hits;
}

function trackedFiles() {
  return execFileSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' })
    .split('\n')
    .filter((file) => file && isScanned(file));
}

function main() {
  let count = 0;
  for (const file of trackedFiles()) {
    const text = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    for (const hit of scanText(file, text)) {
      console.log(`${file}:${hit.line}:${hit.column}: "${hit.text}": write "${hit.suggestion}"`);
      count++;
    }
  }
  if (count > 0) {
    console.error(`\n${count} account terminology issue(s). See CLAUDE.md, "Account terminology in documentation".`);
    process.exitCode = 1;
  } else {
    console.log('Account terminology: no issue found.');
  }
}

if (require.main === module) {
  main();
}

module.exports = { isScanned, scanText };
