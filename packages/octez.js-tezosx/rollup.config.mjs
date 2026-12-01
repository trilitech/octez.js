import { isAbsolute } from 'node:path';
import typescript from 'rollup-plugin-typescript2';

export default {
  input: 'src/octez.js-tezosx.ts',
  output: { file: 'dist/octez.js-tezosx.mjs', format: 'es', sourcemap: true },
  external: (id) => !id.startsWith('.') && !isAbsolute(id),
  plugins: [typescript({ tsconfig: './tsconfig.prod.json', useTsconfigDeclarationDir: true })],
};
