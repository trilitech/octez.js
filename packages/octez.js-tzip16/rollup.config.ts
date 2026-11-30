import camelCase from 'lodash.camelcase';
import typescript from 'rollup-plugin-typescript2';
import json from '@rollup/plugin-json';
import commonjs from '@rollup/plugin-commonjs';
import { nodeResolve } from '@rollup/plugin-node-resolve';

const pkg = require('./package.json');

const libraryName = 'octez.js-tzip16';

export default {
  input: `src/${libraryName}.ts`,
  output: [
    {
      file: pkg.main,
      name: camelCase(libraryName),
      format: 'umd',
      sourcemap: true,
      globals: {
        '@tezos-x/octez.js-core': 'octezJsCore',
        '@tezos-x/octez.js-michelson-encoder': 'michelsonEncoder',
        '@tezos-x/octez.js-utils': 'octezJsUtils',
        '@tezos-x/octez.js': 'octez.js',
        'bignumber.js': 'BigNumber',
        'crypto-js': 'CryptoJS',
        '@tezos-x/octez.js-http-utils': 'httpUtils',
      },
    },
    { file: pkg.module, format: 'es', sourcemap: true },
  ],
  // Indicate here external modules you don't wanna include in your bundle (i.e.: 'lodash')
  external: [
    '@tezos-x/octez.js-core',
    '@tezos-x/octez.js-michelson-encoder',
    '@tezos-x/octez.js-utils',
    '@tezos-x/octez.js',
    'bignumber.js',
    'crypto-js',
    '@tezos-x/octez.js-http-utils',
  ],
  watch: {
    include: 'src/**',
  },
  plugins: [
    nodeResolve({ browser: true }),
    commonjs(),
    // Allow json resolution
    json(),
    // Compile TypeScript files
    typescript({ tsconfig: './tsconfig.prod.json', useTsconfigDeclarationDir: true }),
  ],
};
