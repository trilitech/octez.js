import { expect, it } from 'vitest';
import manifest from '../package.json';
import * as tezosx from '../src/octez.js-tezosx';
import utilsManifest from '../../octez.js-utils/package.json';

it('exports the package release version and source commit', () => {
  expect(tezosx).toHaveProperty('VERSION', {
    version: manifest.version,
    commitHash: expect.stringMatching(/^[0-9a-f]{40}$/),
  });
});

it('declares the octez.js source repository for npm provenance', () => {
  expect(manifest).toHaveProperty(
    'repository.url',
    'git+https://github.com/trilitech/octez.js.git'
  );
});

it('keeps the Tezos X dependencies optional for utils consumers', () => {
  // octez.js-utils still depends on viem and michel-codec for its deprecated tezosx helpers
  // (CLAUDE.md); it must not depend on this package.
  for (const name of ['@tezos-x/octez.js-tezosx']) {
    expect(Object.keys(utilsManifest.dependencies)).not.toContain(name);
  }
});
