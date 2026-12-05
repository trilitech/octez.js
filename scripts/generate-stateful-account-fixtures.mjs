// Regenerate offline with an octez-client of protocol Alpha which has stateful
// accounts (named-key signatures, tzx accounts, the upgrader, rescue keys):
//
//   OCTEZ_CLIENT=/path/to/octez-client node scripts/generate-stateful-account-fixtures.mjs
//
// These are disposable test keys, derived from fixed seeds. No RPC endpoint or existing client
// wallet is used: everything runs in a fresh mockup.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const octezClient = process.env.OCTEZ_CLIENT ?? 'octez-client';
const octezCodec = process.env.OCTEZ_CODEC ?? 'octez-codec';
const protocol = 'ProtoALphaALphaALphaALphaALphaALphaALphaALphaDdp3zK';
const clientVersion = execFileSync(octezClient, ['--version'], { encoding: 'utf8' }).trim();
const scratch = mkdtempSync(join(tmpdir(), 'octez-js-stateful-fixtures-'));
const prefix = ['--base-dir', join(scratch, 'client'), '--mode', 'mockup', '--protocol', protocol];
const client = (args, input) =>
  execFileSync(octezClient, [...prefix, ...args], {
    encoding: 'utf8',
    input,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
const rpc = (method, path, body) =>
  JSON.parse(client(['rpc', method, path, ...(body ? ['with', JSON.stringify(body)] : [])]));
const capture = (text, expression) => {
  const match = text.match(expression);
  if (!match) throw new Error(`Missing Octez output matching ${expression} in:\n${text}`);
  return match[1];
};
const pack = (value, type) =>
  capture(
    client(['hash', 'data', JSON.stringify(value), 'of', 'type', type]),
    /Raw packed data: 0x(\w+)/
  );
const sign = (message, key) =>
  capture(client(['sign', 'bytes', `0x${message}`, 'for', key]), /Signature: ([\w.]+)/);
const seed = (byte) => byte.repeat(32);
const sha256hex = (text) => createHash('sha256').update(text).digest('hex');
const codec = (args) =>
  execFileSync(octezCodec, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
// The SLH-DSA parameter sets, by tag (FIPS 205, Table 2), and their signature lengths.
const slhdsaSets = ['128s', '128f', '192s', '192f', '256s', '256f'].flatMap((set) =>
  ['sha2', 'shake'].map((hash) => `${hash}-${set}`)
);
const slhdsaSignatureLengths = [7856, 16224, 17088, 29792, 35664, 49856];
// Synthetic signature bytes of a given length: Octez checks only their length when it decodes
// them (an operation with such a signature is not valid, but encodes and decodes).
const syntheticSignature = (length) =>
  Buffer.from(Array.from({ length }, (_, i) => (i * 7 + length) & 0xff)).toString('hex');
const show = (alias) => {
  const text = client(['show', 'address', alias, '-S']);
  return {
    publicKeyHash: capture(text, /Hash: (\w+)/),
    publicKey: capture(text, /Public Key: (\w+)/),
    secretKey: capture(text, /Secret Key: unencrypted:(\w+)/),
  };
};
// Base58Check, to name the branch (the first 32 bytes) of a signed operation.
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest();
const b58check = (bytes) => {
  const data = Buffer.concat([bytes, sha256(sha256(bytes)).subarray(0, 4)]);
  let n = BigInt('0x' + data.toString('hex'));
  let out = '';
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const byte of data) {
    if (byte !== 0) break;
    out = '1' + out;
  }
  return out;
};
const bs58decodeCheck = (text) => {
  let n = 0n;
  for (const c of text) n = n * 58n + BigInt(ALPHABET.indexOf(c));
  let hex = n.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  const bytes = Buffer.from(hex, 'hex');
  return bytes.subarray(0, bytes.length - 4);
};
const blockHash = (hex) => b58check(Buffer.concat([Buffer.from([1, 52]), Buffer.from(hex, 'hex')]));
// The signed operation which a dry run prints, as Octez parses it.
const dryRun = (args) => {
  const signed = capture(client([...args, '--dry-run']), /Operation: 0x(\w+)/);
  return parsed(signed);
};
// The signed operation which a command injects, as Octez parses it; then applied. A command which
// provisions a rescue key needs it: its dry run is a simulation with an ephemeral rescue key and
// a dummy signature (so that it prints no operation anyone could inject). With a mempool file,
// the mockup keeps an injected operation in it instead of applying it.
const injected = (args) => {
  const mempool = join(scratch, 'client', 'mockup', 'mempool.json');
  writeFileSync(mempool, '[]');
  client(args);
  const [op] = JSON.parse(readFileSync(mempool, 'utf8'));
  rmSync(mempool);
  const { contents, signature } = op.protocol_data;
  const signed = codec([
    'encode',
    `${protocolCodecPrefix}.operation`,
    'from',
    JSON.stringify({ branch: op.shell_header.branch, contents, signature }),
  ]);
  rpc('post', '/injection/operation', signed);
  return parsed(signed);
};
// The length of the signature element of a signed operation, in hexadecimal: the 0xff or 0xfe
// element (if any) and the 64-byte suffix.
// (Only for 64-byte signatures.)
const signatureHexLength = (signature) =>
  typeof signature === 'string'
    ? 128
    : 2 *
      (4 + (signature.authenticator_hash ? 20 : 0) + Buffer.byteLength(signature.key_name) + 64);
const protocolCodecPrefix = 'alpha';
const parsed = (signed) => {
  const branch = blockHash(signed.slice(0, 64));
  const [op] = rpc('post', '/chains/main/blocks/head/helpers/parse/operations', {
    operations: [{ branch, data: signed.slice(64) }],
    check_signature: false,
  });
  return { signed, branch, contents: op.contents, signature: op.signature };
};

// The signatures of the simulations of operations: Octez simulates a dry run of an operation
// which provisions a rescue key, with a dummy signature.
const simulation = {};

try {
  client(['create', 'mockup']);
  const chainId = rpc('get', '/chains/main/chain_id');
  const headHash = rpc('get', '/chains/main/blocks/head/hash');
  const upgrader = rpc('get', '/chains/main/blocks/head/context/upgrader/contract_hash');
  if (upgrader !== 'KT1UpgradeToStatefuLAccountNow2YZN5k') {
    throw new Error(`This protocol has no upgrader (got ${upgrader})`);
  }

  // Keys. bootstrap1 is an Ed25519 account of the mockup.
  client(['gen', 'keys', 'second', '--sig', 'ed25519', '--seed', seed('04')]);
  client(['gen', 'keys', 'faest', '--sig', 'faest', '--seed', seed('05')]);
  client(['gen', 'keys', 'mldsa', '--sig', 'mldsa44', '--seed', seed('06')]);
  client(['gen', 'keys', 'third', '--sig', 'ed25519', '--seed', seed('07')]);
  client(['gen', 'keys', 'bls', '--sig', 'bls', '--seed', seed('09')]);
  slhdsaSets.forEach((set, tag) =>
    client([
      'gen',
      'keys',
      `slhdsa-${set}`,
      '--sig',
      `slhdsa:${set}`,
      '--seed',
      seed((0x10 + tag).toString(16)),
    ])
  );
  for (const [alias, byte] of [
    ['rescue1', '01'],
    ['rescue2', '02'],
    ['rescue3', '03'],
    ['rescue4', '08'],
    ['rescue5', '0a'],
  ]) {
    client(['gen', 'rescue', 'key', alias, '--unencrypted', '--seed', seed(byte)]);
  }
  const rescueKey = (alias) =>
    capture(client(['show', 'rescue', 'key', alias]), /Rescue key \w+: (\w+)/);
  const keys = {
    bootstrap1: show('bootstrap1'),
    second: show('second'),
    faest: show('faest'),
    mldsa: show('mldsa'),
    third: show('third'),
    bls: show('bls'),
  };
  // SLH-DSA keys of the twelve parameter sets (public parts only: their secret keys are long).
  const slhdsaKeys = Object.fromEntries(
    slhdsaSets.map((set) => {
      const { publicKeyHash, publicKey } = show(`slhdsa-${set}`);
      return [set, { publicKeyHash, publicKey }];
    })
  );
  const rescueKeys = {
    rescue1: rescueKey('rescue1'),
    rescue2: rescueKey('rescue2'),
    rescue3: rescueKey('rescue3'),
    rescue4: rescueKey('rescue4'),
    rescue5: rescueKey('rescue5'),
  };
  const account = keys.bootstrap1.publicKeyHash;

  // Base58 and PACK of the new kinds of keys, key hashes, signatures and addresses.
  const message = '0123456789';
  const signatures = {
    faest: sign(message, 'faest'),
    mldsa: sign(message, 'mldsa'),
    slhdsa: sign(message, 'slhdsa-sha2-128s'),
  };

  // The upgrade of bootstrap1: the consent, its signature, the parameter of the call.
  const consentText = client([
    'show',
    'upgrade',
    'consent',
    'for',
    'bootstrap1',
    'with',
    'rescue',
    'key',
    'rescue1',
  ]);
  const consent = {
    account,
    rescuePublicKey: rescueKeys.rescue1,
    statement: capture(consentText, /Statement: (.*)/),
    packed: capture(consentText, /Bytes: 0x(\w+)/),
  };
  consent.signature = sign(consent.packed, 'bootstrap1');
  const parameterText = client([
    'show',
    'upgrade',
    'parameter',
    'for',
    'bootstrap1',
    'with',
    'rescue',
    'key',
    'rescue1',
  ]);
  const upgradeArgs = [
    'upgrade',
    'bootstrap1',
    'to',
    'stateful',
    'account',
    'with',
    'rescue',
    'key',
    'rescue1',
    '--burn-cap',
    '1',
  ];
  const upgradeCall = injected(upgradeArgs);
  const contractRpc = (address, field) =>
    rpc('get', `/chains/main/blocks/head/context/contracts/${address}/${field}`);
  const upgraded = {
    authenticatorHash: contractRpc(account, 'authenticator_hash'),
    keyring: contractRpc(account, 'authenticator_keys'),
    rescueKey: contractRpc(account, 'rescue_key'),
    managerKey: contractRpc(account, 'manager_key'),
  };

  // Operations of the upgraded account. The first is signed by its default key, which is still
  // the key of its address.
  const transfer = (source, extra = []) =>
    dryRun(['transfer', '1', 'from', source, 'to', 'bootstrap2', '--burn-cap', '1', ...extra]);
  const operations = { upgrade: upgradeCall, defaultKey: transfer('bootstrap1') };
  operations.addKey = dryRun([
    'add',
    'key',
    'second:second',
    'for',
    'bootstrap1',
    '--burn-cap',
    '1',
  ]);
  client(['add', 'key', 'second:second', 'for', 'bootstrap1', '--burn-cap', '1']);
  client(['add', 'key', 'faest:faest', 'for', 'bootstrap1', '--burn-cap', '1']);
  client(['add', 'key', 'mldsa:mldsa', 'for', 'bootstrap1', '--burn-cap', '1']);
  client(['add', 'key', 'slhdsa:slhdsa-sha2-128s', 'for', 'bootstrap1', '--burn-cap', '1']);
  operations.removeKey = dryRun([
    'remove',
    'key',
    'mldsa',
    'from',
    'bootstrap1',
    '--burn-cap',
    '1',
  ]);
  operations.setKeys = dryRun([
    'set',
    'keys',
    'for',
    'bootstrap1',
    'to',
    'default:bootstrap1',
    'second:second',
    '--burn-cap',
    '1',
  ]);
  operations.namedEd25519 = transfer('bootstrap1', ['--key-name', 'second']);
  operations.namedFaest = transfer('bootstrap1', ['--key-name', 'faest']);
  operations.namedMldsa = transfer('bootstrap1', ['--key-name', 'mldsa']);
  operations.namedSlhdsa = transfer('bootstrap1', ['--key-name', 'slhdsa']);
  // Votes of a stateful delegate: plain while its default key is the key of its address (and no
  // key name is given), a named-key signature otherwise. The mockup has no `submit proposals`
  // (it needs the protocols of a node): the proposals are forged and signed by octez-client, and
  // Octez validates them (preapply checks their signature and the authentication rule).
  const vote = (signer, keyName) => {
    const branch = rpc('get', '/chains/main/blocks/head/hash');
    const { voting_period } = rpc('get', '/chains/main/blocks/head/votes/current_period');
    const contents = [
      { kind: 'proposals', source: account, period: voting_period.index, proposals: [protocol] },
    ];
    const unsigned = rpc('post', '/chains/main/blocks/head/helpers/forge/operations', {
      branch,
      contents,
    });
    const authenticatorHash = contractRpc(account, 'authenticator_hash');
    const suffix =
      keyName === undefined
        ? ''
        : 'fe' +
          Buffer.from(bs58decodeCheck(chainId).subarray(3)).toString('hex') +
          '01' +
          authenticatorHash +
          Buffer.byteLength(keyName).toString(16).padStart(8, '0') +
          Buffer.from(keyName).toString('hex');
    const raw = sign(`03${unsigned}${suffix}`, signer);
    const signature =
      keyName === undefined
        ? raw
        : { authenticator_hash: authenticatorHash, key_name: keyName, signature: raw };
    const [applied] = rpc('post', `/chains/${chainId}/blocks/head/helpers/preapply/operations`, [
      { protocol, branch, contents, signature },
    ]);
    const signed = codec([
      'encode',
      `${protocolCodecPrefix}.operation`,
      'from',
      JSON.stringify({ branch, contents, signature }),
    ]);
    return { ...parsed(signed), unsigned, preapplied: applied.contents.map(({ kind }) => kind) };
  };
  operations.proposalsPlain = vote('bootstrap1');
  operations.proposalsNamed = vote('second', 'second');
  const setRescueKeyArgs = [
    'set',
    'rescue',
    'key',
    'for',
    'bootstrap1',
    'with',
    'rescue3',
    '--burn-cap',
    '1',
  ];
  simulation.setRescueKey = dryRun(setRescueKeyArgs).signature;
  operations.setRescueKey = injected(setRescueKeyArgs);
  const afterKeys = {
    authenticatorHash: contractRpc(account, 'authenticator_hash'),
    keyring: contractRpc(account, 'authenticator_keys'),
  };

  // A tzx account: its address, its funding, its Init_account (with Set_rescue_key), and an
  // operation from it.
  const salt = '0102030405060708';
  const tzx = capture(
    client(['compute', 'tzx', 'address', 'from', 'keys', 'default:second', '--salt', `0x${salt}`]),
    /(tzx\w+)/
  );
  client(['transfer', '100', 'from', 'bootstrap2', 'to', tzx, '--burn-cap', '1']);
  operations.toTzx = dryRun(['transfer', '2', 'from', 'bootstrap2', 'to', tzx, '--burn-cap', '1']);
  const initArgs = [
    'init',
    'tzx',
    'account',
    'fresh',
    'with',
    'rescue',
    'key',
    'rescue2',
    'and',
    'keys',
    'default:second',
    '--salt',
    `0x${salt}`,
    '--burn-cap',
    '1',
  ];
  simulation.initAccount = dryRun(initArgs).signature;
  operations.initAccount = injected(initArgs);
  operations.fromTzx = dryRun([
    'transfer',
    '1',
    'from',
    tzx,
    'to',
    'bootstrap2',
    '--burn-cap',
    '1',
  ]);
  // A tzx account whose Init_account is signed by another key than `default`: a named-key
  // signature without authenticator hash.
  const salt2 = '0a0b';
  const tzx2 = capture(
    client([
      'compute',
      'tzx',
      'address',
      'from',
      'keys',
      'default:second',
      'alt:third',
      '--salt',
      `0x${salt2}`,
    ]),
    /(tzx\w+)/
  );
  client(['transfer', '100', 'from', 'bootstrap2', 'to', tzx2, '--burn-cap', '1']);
  const initAccountNamedArgs = [
    'init',
    'tzx',
    'account',
    'fresh2',
    'with',
    'rescue',
    'key',
    'rescue4',
    'and',
    'keys',
    'default:second',
    'alt:third',
    '--salt',
    `0x${salt2}`,
    '--signing-key',
    'alt',
    '--burn-cap',
    '1',
  ];
  simulation.initAccountNamed = dryRun(initAccountNamedArgs).signature;
  operations.initAccountNamed = injected(initAccountNamedArgs);
  const tzxAccount2 = {
    address: tzx2,
    salt: salt2,
    keys: [
      ['default', keys.second.publicKey],
      ['alt', keys.third.publicKey],
    ],
  };
  const tzxAccount = {
    address: tzx,
    salt,
    keys: [['default', keys.second.publicKey]],
    authenticatorHash: contractRpc(tzx, 'authenticator_hash'),
    keyring: contractRpc(tzx, 'authenticator_keys'),
    rescueKey: contractRpc(tzx, 'rescue_key'),
  };
  const provisioned = {
    rescue2: rpc(
      'post',
      '/chains/main/blocks/head/context/rescue_keys/provisioned',
      rescueKeys.rescue2
    ),
    rescue3: rpc(
      'post',
      '/chains/main/blocks/head/context/rescue_keys/provisioned',
      rescueKeys.rescue3
    ),
  };

  // BLS keys enter a keyring with their proof of possession: %add_key and %set_keys of the
  // upgraded account (dry runs, the keyring is unchanged), and a tzx account whose keyring has a
  // BLS key (its Init_account carries the proof in bls_proofs). octez-client signs the proofs with
  // the secret key of the BLS key in its wallet.
  operations.addKeyBls = dryRun(['add', 'key', 'bls:bls', 'for', 'bootstrap1', '--burn-cap', '1']);
  operations.setKeysBls = dryRun([
    'set',
    'keys',
    'for',
    'bootstrap1',
    'to',
    'default:bootstrap1',
    'bls:bls',
    'second:second',
    '--burn-cap',
    '1',
  ]);
  const salt3 = '0c';
  const tzx3 = capture(
    client([
      'compute',
      'tzx',
      'address',
      'from',
      'keys',
      'default:second',
      'bls:bls',
      '--salt',
      `0x${salt3}`,
    ]),
    /(tzx\w+)/
  );
  client(['transfer', '100', 'from', 'bootstrap2', 'to', tzx3, '--burn-cap', '1']);
  const initAccountBlsArgs = [
    'init',
    'tzx',
    'account',
    'fresh3',
    'with',
    'rescue',
    'key',
    'rescue5',
    'and',
    'keys',
    'default:second',
    'bls:bls',
    '--salt',
    `0x${salt3}`,
    '--burn-cap',
    '1',
  ];
  simulation.initAccountBls = dryRun(initAccountBlsArgs).signature;
  operations.initAccountBls = injected(initAccountBlsArgs);
  const tzxAccount3 = {
    address: tzx3,
    salt: salt3,
    keys: [
      ['default', keys.second.publicKey],
      ['bls', keys.bls.publicKey],
    ],
    keyring: contractRpc(tzx3, 'authenticator_keys'),
  };

  const packed = {
    tzxAddress: pack(tzx, 'address'),
    faestKey: pack(keys.faest.publicKey, 'key'),
    faestKeyHash: pack(keys.faest.publicKeyHash, 'key_hash'),
    faestSignature: pack(signatures.faest, 'signature'),
    slhdsaKeys: Object.fromEntries(
      slhdsaSets.map((set) => [set, pack(slhdsaKeys[set].publicKey, 'key')])
    ),
    slhdsaKeyHash: pack(slhdsaKeys['sha2-128s'].publicKeyHash, 'key_hash'),
    slhdsaSignature: pack(signatures.slhdsa, 'signature'),
  };

  // SLH-DSA signatures of every length, in Base58Check and in operations (plain and named-key),
  // with synthetic bytes: Octez decodes the binary operation which octez.js should forge, and
  // re-encodes it to the same bytes. Long values are recorded by their SHA-256 digest.
  const base = operations.namedEd25519;
  const unsignedHex = base.signed.slice(0, base.signed.length - signatureHexLength(base.signature));
  const slhdsaSignatureVectors = slhdsaSignatureLengths.map((length, i) => {
    const sig = syntheticSignature(length);
    const prefix = sig.slice(0, sig.length - 128);
    const suffix = sig.slice(sig.length - 128);
    const tag = (7 + i).toString(16).padStart(2, '0');
    const plain = unsignedHex + 'ff' + tag + prefix + suffix;
    const hash = base.signature.authenticator_hash;
    const named =
      unsignedHex +
      'feff' +
      hash +
      '06' +
      Buffer.from('slhdsa').toString('hex') +
      'ff' +
      tag +
      prefix +
      suffix;
    const decode = (hex) => {
      const json = codec(['decode', `${protocolCodecPrefix}.operation`, 'from', hex]);
      const reencoded = codec(['encode', `${protocolCodecPrefix}.operation`, 'from', json]);
      if (reencoded !== hex) throw new Error(`Octez re-encodes a signed operation differently`);
      return JSON.parse(json).signature;
    };
    const plainSignature = decode(plain);
    const namedSignature = decode(named);
    if (namedSignature.signature !== plainSignature) throw new Error('signature mismatch');
    return {
      length,
      prefixTag: 7 + i,
      base58Sha256: sha256hex(plainSignature),
      base58Head: plainSignature.slice(0, 16),
      plainSha256: sha256hex(plain),
      namedSha256: sha256hex(named),
      named: { ...namedSignature, signature: undefined },
    };
  });

  // Unsigned forging of the new operations by Octez.
  const forged = {};
  for (const [name, contents] of Object.entries({
    initAccount: operations.initAccount.contents,
    initAccountBls: operations.initAccountBls.contents,
    setRescueKey: operations.setRescueKey.contents,
    toTzx: operations.toTzx.contents,
    fromTzx: operations.fromTzx.contents,
  })) {
    const branch = headHash;
    forged[name] = {
      branch,
      contents,
      unsigned: rpc('post', '/chains/main/blocks/head/helpers/forge/operations', {
        branch,
        contents,
      }),
    };
  }

  const fixture = {
    provenance: {
      clientVersion,
      protocol,
      generator: 'scripts/generate-stateful-account-fixtures.mjs',
    },
    chainId,
    upgrader,
    keys,
    slhdsaKeys,
    rescueKeys,
    message,
    signatures,
    packed,
    consent,
    upgradeParameter: parameterText,
    upgraded,
    afterKeys,
    tzxAccount,
    tzxAccount2,
    tzxAccount3,
    provisioned,
    operations,
    forged,
    slhdsaSignatureVectors,
    simulation,
  };
  mkdirSync(new URL('../test-fixtures/', import.meta.url), { recursive: true });
  writeFileSync(
    new URL('../test-fixtures/stateful-accounts.ts', import.meta.url),
    '// Offline Octez reference vectors. Public test keys, never use for real funds.\n' +
      '// Regenerate with scripts/generate-stateful-account-fixtures.mjs.\n' +
      `export const statefulAccounts = ${JSON.stringify(fixture, null, 2)};\n`
  );
  console.log('Wrote test-fixtures/stateful-accounts.ts; all signed operations parsed by Octez.');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
