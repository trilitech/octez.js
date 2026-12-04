import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import {
  encodeOperationSignature,
  forAuthSignedSuffix,
  forgeSignedOperation,
  LocalForger,
  parseSignedOperation,
  ProtocolsHash,
} from '../src/octez.js-local-forging';
import { b58DecodeAndCheckPrefix, PrefixV2, verifySignature } from '@tezos-x/octez.js-utils';
import { NamedKeySignature, OperationContents } from '@tezos-x/octez.js-rpc';

const forger = new LocalForger(ProtocolsHash.ProtoALpha);
type Operation = (typeof fixture.operations)[keyof typeof fixture.operations];
const operations = Object.entries(fixture.operations) as [string, Operation][];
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

    it('carries the key name, the hash and the scheme of a named-key signature', () => {
      const { signature } = fixture.operations.namedFaest as { signature: NamedKeySignature };
      expect(signature.key_name).toBe('faest');
      expect(signature.authenticator_hash).toBe(fixture.afterKeys.authenticatorHash);
      expect(signature.signature.startsWith('fasig')).toBe(true);
      const element = encodeOperationSignature(signature);
      // 0xfe, the hash, the key name, the FAEST prefix (tag 6), then the 64-byte suffix.
      expect(element.slice(0, 4)).toBe('feff');
      expect(element.slice(44, 56)).toBe('056661657374');
      expect(element.slice(56, 60)).toBe('ff06');
      expect(element.length / 2).toBe(1 + 21 + 6 + 1 + 5170 + 1);
    });

    it('refuses a named-key signature of a non-manager operation', () => {
      const signature = fixture.operations.defaultKey.signature as NamedKeySignature;
      expect(() =>
        forgeSignedOperation(fixture.forged.toTzx.unsigned, signature, [
          { kind: 'failing_noop', arbitrary: '00' } as OperationContents,
        ])
      ).toThrow(/only signs manager operations/);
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
      ['the default key of a tzx account', fixture.operations.fromTzx, 'second'],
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
