import * as tezosx from '@tezos-x/octez.js-tezosx';
import { exerciseTezosX } from './tezosx.runtime.mjs';

globalThis.tezosxResult = exerciseTezosX(tezosx);
