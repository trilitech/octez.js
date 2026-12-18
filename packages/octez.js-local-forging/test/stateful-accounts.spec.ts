import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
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
  buf2hex,
  PrefixV2,
  verifySignature,
} from '@tezos-x/octez.js-utils';
import { NamedKeySignature, OperationContents } from '@tezos-x/octez.js-rpc';

const forger = new LocalForger(ProtocolsHash.ProtoALpha);
type Operation = (typeof fixture.operations)[keyof typeof fixture.operations];
// Named-key signatures by FAEST (Alpha only) and SLH-DSA keys are Alpha's vectors: Vienna's
// SLH-DSA signatures and its named-key encoding differ, and come with its named-key signing.
const operations = (Object.entries(fixture.operations) as [string, Operation][]).filter(
  ([name]) => name !== 'namedFaest' && name !== 'namedSlhdsa'
);
const unsignedLength = (op: Operation) =>
  op.signed.length - encodeOperationSignature(op.signature as never).length;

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

  describe('signed operations', () => {
    it.each(operations)('parses the signed operation %s as Octez', (_, op) => {
      expect(parseSignedOperation(op.signed)).toEqual({
        branch: op.branch,
        contents: op.contents,
        signature: op.signature,
      });
    });

    it.each(operations)('forges the signed operation %s as Octez', async (_, op) => {
      const unsigned = await forger.forge({
        branch: op.branch,
        contents: op.contents as OperationContents[],
      });
      expect(unsigned).toBe(op.signed.slice(0, unsignedLength(op)));
      expect(
        forgeSignedOperation(unsigned, op.signature as never, op.contents as OperationContents[])
      ).toBe(op.signed);
    });

    it('refuses a named-key signature of an operation which is neither manager nor voting', () => {
      const signature = fixture.operations.defaultKey.signature as NamedKeySignature;
      const forge = (contents: OperationContents[]) => () =>
        forgeSignedOperation(fixture.forged.toTza.unsigned, signature, contents);
      expect(forge([{ kind: 'failing_noop', arbitrary: '00' } as OperationContents])).toThrow(
        /only signs manager and voting operations/
      );
      // A voting operation is signed alone, as Octez checks it.
      const proposals = fixture.operations.proposalsNamed.contents as OperationContents[];
      const transfer = fixture.operations.defaultKey.contents as OperationContents[];
      expect(forge([...proposals, ...proposals])).toThrow(/only signs manager and voting/);
      expect(forge([...proposals, ...transfer])).toThrow(/only signs manager and voting/);
      expect(forge(proposals)).not.toThrow();
    });

    it('refuses an option byte other than 0x00 and 0xff', () => {
      const op = fixture.operations.defaultKey;
      const at = unsignedLength(op) + 2;
      expect(op.signed.slice(at, at + 2)).toBe('ff');
      const malleated = op.signed.slice(0, at) + '01' + op.signed.slice(at + 2);
      expect(() => parseSignedOperation(malleated)).toThrow(/presence byte/);
    });
  });

  describe('the bytes signed by a named-key signature', () => {
    const cases: [string, Operation, string, string?][] = [
      ['the default key of an upgraded account', fixture.operations.defaultKey, 'bootstrap1'],
      ['another key of the keyring', fixture.operations.namedEd25519, 'second'],
      ['the default key of a tza account', fixture.operations.fromTza, 'second'],
      ['the key of a vote', fixture.operations.proposalsNamed, 'second'],
      ['the key which creates a tza account', fixture.operations.initAccountNamed, 'third'],
    ];

    it.each(cases)('are those Octez signs, for %s', (_, op, key) => {
      const signature = op.signature as NamedKeySignature;
      const suffix = forAuthSignedSuffix({
        chainId: fixture.chainId,
        authenticatorHash: signature.authenticator_hash,
        keyName: signature.key_name,
      });
      const unsigned = op.signed.slice(0, unsignedLength(op));
      const publicKey = fixture.keys[key as keyof typeof fixture.keys].publicKey;
      expect(
        verifySignature(unsigned + suffix, publicKey, signature.signature, new Uint8Array([3]))
      ).toBe(true);
      // The suffix binds the chain, the hash and the name: the signature fails without it.
      expect(verifySignature(unsigned, publicKey, signature.signature, new Uint8Array([3]))).toBe(
        false
      );
      expect(
        verifySignature(
          unsigned +
            forAuthSignedSuffix({
              chainId: fixture.chainId,
              authenticatorHash: signature.authenticator_hash,
              keyName: `${signature.key_name}x`,
            }),
          publicKey,
          signature.signature,
          new Uint8Array([3])
        )
      ).toBe(false);
    });

    it('encodes the chain, the hash option (0x01) and the 4-byte length of the name', () => {
      const chain = Buffer.from(
        b58DecodeAndCheckPrefix(fixture.chainId, [PrefixV2.ChainID], true)
      ).toString('hex');
      expect(
        forAuthSignedSuffix({
          chainId: fixture.chainId,
          authenticatorHash: fixture.upgraded.authenticatorHash,
          keyName: 'default',
        })
      ).toBe(
        'fe' +
          chain +
          '01' +
          fixture.upgraded.authenticatorHash +
          '00000007' +
          Buffer.from('default').toString('hex')
      );
      expect(forAuthSignedSuffix({ chainId: fixture.chainId, keyName: 'a' })).toBe(
        `fe${chain}0000000001` + '61'
      );
    });
  });
});
