// Regenerate offline with an octez-client of protocol Alpha which has stateful
// accounts (named-key signatures, tzx accounts, the upgrader, rescue keys):
//
//   OCTEZ_CLIENT=/path/to/octez-client node scripts/generate-stateful-account-fixtures.mjs
//
// These are disposable test keys, derived from fixed seeds. No RPC endpoint or existing client
// wallet is used: everything runs in a fresh mockup.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const octezClient = process.env.OCTEZ_CLIENT ?? 'octez-client';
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
const blockHash = (hex) => b58check(Buffer.concat([Buffer.from([1, 52]), Buffer.from(hex, 'hex')]));
// The signed operation which a dry run prints, as Octez parses it.
const dryRun = (args) => {
  const signed = capture(client([...args, '--dry-run']), /Operation: 0x(\w+)/);
  const branch = blockHash(signed.slice(0, 64));
  const [parsed] = rpc('post', '/chains/main/blocks/head/helpers/parse/operations', {
    operations: [{ branch, data: signed.slice(64) }],
    check_signature: false,
  });
  return { signed, branch, contents: parsed.contents, signature: parsed.signature };
};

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
  for (const [alias, byte] of [
    ['rescue1', '01'],
    ['rescue2', '02'],
    ['rescue3', '03'],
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
  };
  const rescueKeys = {
    rescue1: rescueKey('rescue1'),
    rescue2: rescueKey('rescue2'),
    rescue3: rescueKey('rescue3'),
  };
  const account = keys.bootstrap1.publicKeyHash;

  // Base58 and PACK of the new kinds of keys, key hashes, signatures and addresses.
  const message = '0123456789';
  const signatures = {
    faest: sign(message, 'faest'),
    mldsa: sign(message, 'mldsa'),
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
  const upgradeCall = dryRun([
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
  ]);
  client([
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
  ]);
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
  operations.setRescueKey = dryRun([
    'set',
    'rescue',
    'key',
    'for',
    'bootstrap1',
    'with',
    'rescue3',
    '--burn-cap',
    '1',
  ]);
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
  operations.initAccount = dryRun(initArgs);
  client(initArgs);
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

  const packed = {
    tzxAddress: pack(tzx, 'address'),
    faestKey: pack(keys.faest.publicKey, 'key'),
    faestKeyHash: pack(keys.faest.publicKeyHash, 'key_hash'),
    faestSignature: pack(signatures.faest, 'signature'),
  };

  // Unsigned forging of the new operations by Octez.
  const forged = {};
  for (const [name, contents] of Object.entries({
    initAccount: operations.initAccount.contents,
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
    rescueKeys,
    message,
    signatures,
    packed,
    consent,
    upgradeParameter: parameterText,
    upgraded,
    afterKeys,
    tzxAccount,
    provisioned,
    operations,
    forged,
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
