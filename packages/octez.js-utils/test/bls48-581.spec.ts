import {
  bls48CoreSign,
  bls48Dst,
  bls48HashToG2,
  bls48KeyGen,
  bls48PopProve,
  bls48PublicKey,
  bls48PublicKeyIsWellFormed,
  bls48Sign,
  expandMessageXmd,
} from '../src/bls48-581';
import { b58DecodeAndCheckPrefix, b58Encode, encodeKey, getPkhfromPk } from '../src/encoding';
import { PrefixV2 } from '../src/constants';
import { hashToG2Vectors, keygenVectors, signatureVectors } from './data/bls48-581-vectors';

const hex = (s: string) => new Uint8Array(Buffer.from(s, 'hex'));
const toHex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const ascii = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'));

describe('BLS48-581 (tz7, protocol Vienna)', () => {
  it('expands messages as RFC 9380 (appendix K.3, SHA-512)', () => {
    const dst = ascii('QUUX-V01-CS02-with-expander-SHA512-256');
    expect(toHex(expandMessageXmd(ascii(''), dst, 32))).toBe(
      '6b9a7312411d92f921c6f68ca0b6380730a1a4d982c507211a90964c394179ba'
    );
    expect(toHex(expandMessageXmd(ascii('abc'), dst, 32))).toBe(
      '0da749f12fbe5483eb066a5f595055679b976e93abe9be6f0f6318bce7aca8dc'
    );
    expect(toHex(expandMessageXmd(ascii('abc'), dst, 128))).toBe(
      '7f1dddd13c08b543f2e2037b14cefb255b44c83cc397c1786d975653e36a6b11bdd7732d8b38adb4a0edc26a0cef4bb45217135456e58fbca1703cd6032cb1347ee720b87972d63fbf232587043ed2901bce7f22610c0419751c065922b488431851041310ad659e4b23520e1772ab29dcdeb2002222a363f0c2b1c972b3efe1'
    );
  });

  it.each(keygenVectors)('derives keys as Octez ($ikm)', ({ ikm, keyInfo, sk, pk }) => {
    expect(toHex(bls48KeyGen(hex(ikm), hex(keyInfo)))).toBe(sk);
    expect(toHex(bls48PublicKey(hex(sk)))).toBe(pk);
    expect(bls48PublicKeyIsWellFormed(hex(pk))).toBe(true);
  });

  it.each(hashToG2Vectors)('hashes to G2 as Octez ($msg)', ({ dst, msg, point }) => {
    expect(toHex(bls48HashToG2(hex(msg), ascii(dst)))).toBe(point);
  });

  it.each(signatureVectors)('signs as Octez ($scheme)', ({ scheme, sk, msg, sig }) => {
    const key = hex(sk);
    const pk = bls48PublicKey(key);
    const signature =
      scheme === 'NUL'
        ? bls48CoreSign(key, hex(msg), bls48Dst('NUL'))
        : scheme === 'AUG'
          ? bls48CoreSign(key, new Uint8Array([...pk, ...hex(msg)]), bls48Dst('AUG'))
          : scheme === 'POP'
            ? bls48Sign(key, hex(msg))
            : bls48PopProve(key);
    expect(toHex(signature)).toBe(sig);
  });

  it('refuses keys out of range and malformed public keys', () => {
    expect(() => bls48PublicKey(new Uint8Array(65))).toThrow();
    expect(() => bls48PublicKey(new Uint8Array(32))).toThrow();
    expect(() => bls48KeyGen(new Uint8Array(31))).toThrow();
    const pk = hex(keygenVectors[0].pk);
    expect(bls48PublicKeyIsWellFormed(pk.slice(1))).toBe(false);
    const uncompressed = pk.slice();
    uncompressed[0] &= 0x7f;
    expect(bls48PublicKeyIsWellFormed(uncompressed)).toBe(false);
  });

  it('encodes tz7 keys and hashes with Octez prefixes and binary tags', () => {
    const pk = b58Encode(hex(keygenVectors[0].pk), PrefixV2.BLS48_581PublicKey);
    expect(pk.startsWith('B8pk')).toBe(true);
    expect(pk).toHaveLength(110);
    const sk = b58Encode(hex(keygenVectors[0].sk), PrefixV2.BLS48_581SecretKey);
    expect(sk.startsWith('B8sk')).toBe(true);
    expect(sk).toHaveLength(99);
    const sig = b58Encode(hex(signatureVectors[0].sig), PrefixV2.BLS48_581Signature);
    expect(sig.startsWith('B8sig')).toBe(true);
    expect(sig).toHaveLength(809);
    const pkh = getPkhfromPk(pk);
    expect(pkh.startsWith('tz7')).toBe(true);
    expect(pkh).toHaveLength(36);
    expect(encodeKey('07' + keygenVectors[0].pk)).toBe(pk);
    expect(b58DecodeAndCheckPrefix(sig, [PrefixV2.BLS48_581Signature])[0]).toHaveLength(584);
  });
});
