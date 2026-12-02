const test = require('node:test');
const assert = require('node:assert/strict');
const { isScanned, scanText } = require('./terminology-lint.js');

test('scans docs, READMEs, CHANGES.md and package sources only', () => {
  assert.ok(isScanned('CHANGES.md'));
  assert.ok(isScanned('README.md'));
  assert.ok(isScanned('packages/octez.js/README.md'));
  assert.ok(isScanned('website/src/content/docs/next/operation_flow.mdx'));
  assert.ok(isScanned('packages/octez.js/src/contract/interface.ts'));
  assert.ok(!isScanned('website/src/content/docs/version-24/operation_flow.mdx'));
  assert.ok(!isScanned('packages/octez.js/test/contract.spec.ts'));
  assert.ok(!isScanned('integration-tests/README.md'));
});

test('reports both terms, singular and plural, with a suggestion', () => {
  const hits = scanText('README.md', 'An implicit account.\nTwo Originated Accounts.');
  assert.deepEqual(
    hits.map((hit) => [hit.line, hit.text, hit.suggestion]),
    [
      [1, 'implicit account', 'user account'],
      [2, 'Originated Accounts', 'smart contract'],
    ]
  );
});

test('allows the "sometimes called" gloss', () => {
  assert.deepEqual(scanText('README.md', 'a user account (sometimes called implicit account)'), []);
  assert.deepEqual(scanText('README.md', 'a contract (sometimes called an originated account)'), []);
});

test('allows a quoted mention of the term', () => {
  assert.deepEqual(scanText('CHANGES.md', 'lists "implicit account" and `originated account`'), []);
  assert.equal(scanText('README.md', 'an "implicit account and more').length, 1);
});

test('finds a term split over two lines', () => {
  const hits = scanText('README.md', 'Send it to an implicit\naccount or a contract.');
  assert.deepEqual(
    hits.map((hit) => [hit.line, hit.column, hit.text]),
    [[1, 15, 'implicit account']]
  );
  const source = ['/**', ' * Sends to an implicit', ' * account.', ' */'].join('\n');
  assert.equal(scanText('packages/octez.js/src/a.ts', source).length, 1);
});

test('does not join a term across a code line or a blank line', () => {
  const source = ['// an implicit', 'const x = 1;', '// account'].join('\n');
  assert.deepEqual(scanText('packages/octez.js/src/a.ts', source), []);
  assert.deepEqual(scanText('README.md', 'an implicit\n\naccount'), []);
});

test('checks only the comments of source files', () => {
  const source = [
    '/** Sends to an implicit account. */',
    ' * from an implicit account',
    "throw new Error('Expected an implicit account');",
  ].join('\n');
  assert.deepEqual(
    scanText('packages/octez.js/src/a.ts', source).map((hit) => hit.line),
    [1, 2]
  );
});
