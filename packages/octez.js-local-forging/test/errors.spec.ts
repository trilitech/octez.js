import { describe, expect, it } from 'vitest';
import {
  InvalidDalCommitmentError,
  InvalidSmartRollupAddressError,
  InvalidSmartRollupCommitmentHashError,
} from '../src/octez.js-local-forging';

describe('error details', () => {
  it.each([
    [InvalidSmartRollupAddressError, 'Invalid smart rollup address "x"'],
    [InvalidSmartRollupCommitmentHashError, 'Invalid smart rollup commitment hash "x"'],
    [InvalidDalCommitmentError, 'Invalid dal commitment "x"'],
  ])('%o appends the optional detail to the message', (ErrorClass, message) => {
    expect(new ErrorClass('x').message).toBe(message);
    const error = new ErrorClass('x', 'with a detail');
    expect(error.message).toBe(`${message} with a detail.`);
    expect(error.errorDetail).toBe('with a detail');
  });
});
