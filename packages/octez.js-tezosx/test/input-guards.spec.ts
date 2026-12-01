import { describe, expect, it } from 'vitest';
import { InvalidHexStringError, ParameterValidationError } from '@tezos-x/octez.js-core';
import {
  buildEvmToMichelsonCall,
  buildMichelsonToEvmCall,
  InvalidMethodSignatureError,
} from '../src/octez.js-tezosx';
import { toCanonicalSignature } from '../src/method-signature';
import { parseHexBytes } from '../src/hex';
import vectors from './data/nac-vectors.json';

describe('toCanonicalSignature', () => {
  it('canonicalizes a signature with or without the function keyword', () => {
    expect(toCanonicalSignature('function transfer(address to, uint amount)')).toBe(
      'transfer(address,uint256)'
    );
    expect(toCanonicalSignature(' transfer(address,uint256) ')).toBe('transfer(address,uint256)');
  });

  it('rejects a value that is not a string', () => {
    const error = (() => {
      try {
        Reflect.apply(toCanonicalSignature, undefined, [42]);
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(InvalidMethodSignatureError);
    expect(error).toBeInstanceOf(ParameterValidationError);
    expect(error).toMatchObject({
      name: 'InvalidMethodSignatureError',
      methodSignature: '42',
      message: 'Invalid ABI function signature "42"',
    });
  });

  it('rejects a string that is not an ABI item', () => {
    expect(() => toCanonicalSignature('not a signature(')).toThrow(InvalidMethodSignatureError);
  });

  it('rejects an ABI item that is not a function', () => {
    expect(() => toCanonicalSignature('function event Transfer(address)')).toThrow(
      InvalidMethodSignatureError
    );
    expect(() => toCanonicalSignature('event Transfer(address indexed from)')).toThrow(
      InvalidMethodSignatureError
    );
  });
});

describe('parseHexBytes', () => {
  it('rejects a value that is not a string', () => {
    expect(() => Reflect.apply(parseHexBytes, undefined, [42])).toThrow(InvalidHexStringError);
  });
});

describe('builders', () => {
  it('rejects a Michelson parameter that is neither hex nor an object', () => {
    for (const parameter of [null, 42]) {
      expect(() =>
        buildEvmToMichelsonCall({
          kind: 'call-michelson',
          destination: vectors.destination,
          entrypoint: 'set',
          parameter: parameter as unknown as string,
        })
      ).toThrow(ParameterValidationError);
    }
  });

  it('rejects a transaction or options that are not objects', () => {
    expect(() => Reflect.apply(buildMichelsonToEvmCall, undefined, [null])).toThrow(
      'Expecting transaction and options objects'
    );
    expect(() =>
      Reflect.apply(buildMichelsonToEvmCall, undefined, [{ to: vectors.evm }, 'options'])
    ).toThrow('Expecting transaction and options objects');
  });
});
