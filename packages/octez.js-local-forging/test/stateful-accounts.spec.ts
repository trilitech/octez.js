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
    // Protocol Alpha's Init_account and Set_rescue_key are not Vienna's.
    const alphaOnly = ['initAccount', 'initAccountBls', 'setRescueKey'];
    const forged = Object.entries(fixture.forged).filter(([name]) => !alphaOnly.includes(name));
    it.each(forged)('forges %s as Octez', async (_, op) => {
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

    // An Init_account as Vienna forges it (vienna.tza): the tag 116, the tza source as `ff` and
    // its hash, the keyring with its proofs, then the salt behind a one-byte length; nothing after.
    it('forges the Init_account of Viennanet as its node', async () => {
      const { init, unsignedHex } = vienna.tza;
      const op = { branch: init.branch, contents: init.contents as unknown as OperationContents[] };
      expect(await forger.forge(op)).toBe(unsignedHex);
      expect(await forger.parse(unsignedHex)).toEqual(op);
      const [content] = init.contents;
      const tza = buf2hex(b58DecodeAndCheckPrefix(content.source, [PrefixV2.TzaAccountHash], true));
      expect(unsignedHex.slice(64, 68 + 40)).toBe(`74ff${tza}`);
      expect(unsignedHex.endsWith(`20${content.salt}`)).toBe(true);
    });

    it('refuses a salt longer than 32 bytes', () => {
      const [init] = vienna.tza.init.contents;
      expect(() =>
        forger.forge({
          branch: vienna.tza.init.branch,
          contents: [{ ...init, salt: '00'.repeat(33) } as unknown as OperationContents],
        })
      ).toThrow(/salt/);
    });
  });

  // Named-key signatures (For_auth) as protocol Vienna forges them, checked against operations a
  // Viennanet node applied (vienna.namedKey): each forges to the bytes whose hash the chain gave
  // it, parses back to the same signature, and verifies with the key of its name over the
  // operation and the suffix Vienna signs.
  describe('signed operations (protocol Vienna)', () => {
    // With the tza account's creation and first transfer, whose keyring is the one created.
    const named = [
      ...Object.entries(vienna.namedKey),
      ...(['init', 'send'] as const).map(
        (name) => [`tza ${name}`, { ...vienna.tza[name], keyring: vienna.tza.keyring }] as const
      ),
    ];
    const viennaForger = new LocalForger(ProtocolsHash.ProtoALpha);
    const signedOf = async (op: (typeof named)[number][1]) => {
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
