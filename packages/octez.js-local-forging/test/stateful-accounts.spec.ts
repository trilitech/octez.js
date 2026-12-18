import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { vienna } from '../../../test-fixtures/vienna';
import { blake2b } from '@noble/hashes/blake2.js';
import {
  encodeOperationSignature,
  forAuthSignedSuffix,
  forgeSignedOperation,
  LocalForger,
  parseSignedOperation,
  ProtocolsHash,
} from '../src/octez.js-local-forging';
import {
  b58DecodeAndCheckPrefix,
  b58Encode,
  buf2hex,
  PrefixV2,
  verifySignature,
} from '@tezos-x/octez.js-utils';
import { NamedKeySignature, OperationContents } from '@tezos-x/octez.js-rpc';

const forger = new LocalForger(ProtocolsHash.ProtoALpha);
describe('Stateful accounts: forging against Octez', () => {
  describe('unsigned operations', () => {
    it.each(Object.entries(fixture.forged))('forges %s as Octez', async (_, op) => {
      const forged = await forger.forge({
        branch: op.branch,
        contents: op.contents as OperationContents[],
      });
      expect(forged).toBe(op.unsigned);
      expect(await forger.parse(op.unsigned)).toEqual({
        branch: op.branch,
        contents: op.contents,
      });
    });

    it('forges Init_account with the tag 116 and Set_rescue_key with the tag 117', () => {
      const [init, setRescueKey] = fixture.operations.initAccount.contents;
      const contents = fixture.forged.initAccount.unsigned.slice(64);
      expect(init.kind).toBe('init_account');
      expect(setRescueKey.kind).toBe('set_rescue_key');
      expect(contents.slice(0, 4)).toBe('74ff');
      expect(contents).toContain(`75ff${contents.slice(4, 44)}`);
    });

    it('refuses a salt longer than 32 bytes, and a rescue key of the wrong length', () => {
      const [init, setRescueKey] = fixture.forged.initAccount.contents;
      const forge = (content: object) =>
        forger.forge({
          branch: fixture.forged.initAccount.branch,
          contents: [content as OperationContents],
        });
      expect(() => forge({ ...init, salt: '00'.repeat(33) })).toThrow(/salt/);
      expect(() => forge({ ...setRescueKey, public_key: '00'.repeat(55) })).toThrow(
        /rescue public key/
      );
    });

    it('carries the BLS proofs of an Init_account after its salt, as Octez', async () => {
      const [init] = fixture.forged.initAccountBls.contents;
      const { unsigned } = fixture.forged.initAccountBls;
      expect(init.bls_proofs).toHaveLength(1);
      const proof = buf2hex(
        b58DecodeAndCheckPrefix(init.bls_proofs[0], [PrefixV2.BLS12_381Signature], true)
      );
      // The salt (one byte, 0c), the byte length of the list (100), then the proof with its
      // length (96).
      expect(unsigned).toContain(`010c0000006400000060${proof}`);
      // Without BLS key, the list is empty: 00000000.
      const [plain] = fixture.forged.initAccount.contents;
      expect(fixture.forged.initAccount.unsigned).toContain(`08${plain.salt}00000000`);
      const forge = (content: object) =>
        forger.forge({
          branch: fixture.forged.initAccountBls.branch,
          contents: [content as OperationContents],
        });
      // No bls_proofs: the empty list.
      const { bls_proofs: _, ...withoutProofs } = plain;
      expect(await forge(withoutProofs)).toBe(await forge(plain));
      // Two proofs: the byte length of the list is 200 (spec of tza accounts).
      const two = await forge({ ...init, bls_proofs: [init.bls_proofs[0], init.bls_proofs[0]] });
      expect(two).toContain(`010c000000c800000060${proof}00000060${proof}`);
      expect((await forger.parse(two)).contents[0]).toMatchObject({
        bls_proofs: [init.bls_proofs[0], init.bls_proofs[0]],
      });
      expect(() => forge({ ...init, bls_proofs: Array(11).fill(init.bls_proofs[0]) })).toThrow(
        /bls_proofs/
      );
      expect(() => forge({ ...init, bls_proofs: [fixture.signatures.mldsa] })).toThrow();
    });
  });

  // Named-key signatures (For_auth) as protocol Vienna forges them, checked against operations a
  // Viennanet node applied (vienna.namedKey): each forges to the bytes whose hash the chain gave
  // it, parses back to the same signature, and verifies with the key of its name over the
  // operation and the suffix Vienna signs.
  describe('signed operations (protocol Vienna)', () => {
    const named = Object.entries(vienna.namedKey);
    const viennaForger = new LocalForger(ProtocolsHash.ProtoALpha);
    const signedOf = async (op: (typeof vienna.namedKey)[keyof typeof vienna.namedKey]) => {
      const unsigned = await viennaForger.forge({
        branch: op.branch,
        contents: op.contents as unknown as OperationContents[],
      });
      const signature = op.signature as NamedKeySignature;
      return {
        unsigned,
        signature,
        signed: forgeSignedOperation(unsigned, signature, op.contents as never),
      };
    };
    const operationHash = (hex: string) =>
      b58Encode(blake2b(Buffer.from(hex, 'hex'), { dkLen: 32 }), PrefixV2.OperationHash);

    it.each(named)('forges %s to the bytes the chain applied', async (_, op) => {
      const { signed } = await signedOf(op);
      expect(operationHash(signed)).toBe(op.hash);
    });

    it.each(named)('parses %s back to its signature', async (_, op) => {
      const { signed, signature } = await signedOf(op);
      const parsed = parseSignedOperation(signed);
      expect(parsed.branch).toBe(op.branch);
      expect(parsed.contents).toEqual(op.contents);
      const back = parsed.signature as NamedKeySignature;
      expect(back.authenticator_hash).toBe(signature.authenticator_hash);
      expect(back.key_name).toBe(signature.key_name);
      expect(
        Buffer.from(b58DecodeAndCheckPrefix(back.signature)[0]).equals(
          Buffer.from(b58DecodeAndCheckPrefix(signature.signature)[0])
        )
      ).toBe(true);
    });

    it.each(named)(
      'signs %s with the key of its name, over the suffix Vienna signs',
      async (_, op) => {
        const { unsigned, signature } = await signedOf(op);
        const key = op.keyring.find(({ name }) => name === signature.key_name)!.public_key;
        const suffix = (keyName: string) =>
          forAuthSignedSuffix({
            chainId: vienna.provenance.chainId,
            authenticatorHash: signature.authenticator_hash,
            keyName,
          });
        const watermark = new Uint8Array([3]);
        expect(
          verifySignature(
            unsigned + suffix(signature.key_name),
            key,
            signature.signature,
            watermark
          )
        ).toBe(true);
        // The suffix binds the chain, the hash and the name.
        expect(verifySignature(unsigned, key, signature.signature, watermark)).toBe(false);
        expect(
          verifySignature(
            unsigned + suffix(`${signature.key_name}x`),
            key,
            signature.signature,
            watermark
          )
        ).toBe(false);
      }
    );

    it('encodes the element: 0xfe, the case 0x00, the 32-byte hash, the name, the prefix option', async () => {
      const { signature } = await signedOf(vienna.namedKey.sendNamed);
      const element = encodeOperationSignature(signature);
      const name = Buffer.from(signature.key_name).toString('hex');
      expect(element).toBe(
        'fe00' + signature.authenticator_hash + '06' + name + '00' + element.slice(-128)
      );
      // An ML-DSA-44 signature carries its prefix: 0xff, the tag 4, then all but its last 64 bytes.
      const pq = encodeOperationSignature(vienna.namedKey.sendMldsa.signature as NamedKeySignature);
      expect(pq.slice(0, 4)).toBe('fe00');
      expect(pq.slice(68, 74)).toBe('02' + Buffer.from('pq').toString('hex'));
      expect(pq.slice(74, 78)).toBe('ff04');
      // 0xfe, case, hash, name, presence, then the tag and the signature (its last 64 bytes the suffix).
      expect(pq.length / 2).toBe(1 + 1 + 32 + 1 + 2 + 1 + 1 + 2420);
    });

    it('encodes the signed suffix: 0xfe, the case 0x00, the chain, the hash, the 4-byte name length', () => {
      const chain = Buffer.from(
        b58DecodeAndCheckPrefix(vienna.provenance.chainId, [PrefixV2.ChainID], true)
      ).toString('hex');
      const hash = vienna.upgrade.authenticatorHash;
      expect(
        forAuthSignedSuffix({
          chainId: vienna.provenance.chainId,
          authenticatorHash: hash,
          keyName: 'default',
        })
      ).toBe('fe00' + chain + hash + '00000007' + Buffer.from('default').toString('hex'));
      expect(() =>
        forAuthSignedSuffix({
          chainId: vienna.provenance.chainId,
          authenticatorHash: hash.slice(0, 40),
          keyName: 'default',
        })
      ).toThrow(/32 bytes/);
    });

    it('refuses another case byte, and a presence byte other than 0x00 and 0xff', async () => {
      const { signed, unsigned } = await signedOf(vienna.namedKey.sendMldsa);
      const at = unsigned.length; // the element: fe, then the case byte
      expect(signed.slice(at, at + 4)).toBe('fe00');
      const otherCase = signed.slice(0, at + 2) + '01' + signed.slice(at + 4);
      expect(() => parseSignedOperation(otherCase)).toThrow(/case 1/);
      const presence = at + 4 + 64 + 2 + 4; // after the hash, the name length and "pq"
      expect(signed.slice(presence, presence + 2)).toBe('ff');
      const malleated = signed.slice(0, presence) + '01' + signed.slice(presence + 2);
      expect(() => parseSignedOperation(malleated)).toThrow(/presence byte/);
    });

    it('refuses a named-key signature of an operation which is neither manager nor voting', async () => {
      const { unsigned, signature } = await signedOf(vienna.namedKey.sendNamed);
      expect(() =>
        forgeSignedOperation(unsigned, signature, [
          { kind: 'failing_noop', arbitrary: '00' } as OperationContents,
        ])
      ).toThrow(/only signs manager and voting operations/);
    });
  });
});
