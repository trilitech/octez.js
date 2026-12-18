// Reference vectors of protocol Vienna (stateful accounts, SLH-DSA), taken from a Viennanet node
// and from the chain, never from octez.js itself: the node encodes, packs, hashes and checks the
// values (normalize_data, pack_data, run_code), and the upgrade is a real operation of Viennanet.
// Public test keys, never use for real funds.
//
//   node scripts/generate-vienna-fixtures.mjs [rpc] > test-fixtures/vienna.ts
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { blake2b } from '@noble/hashes/blake2.js';

const RPC = process.argv[2] ?? 'https://rpc.viennanet.teztnets.com';
const BLOCK = `${RPC}/chains/main/blocks/head`;
const UPGRADE = { hash: 'opR6NHnz8VXKjieG6xgEjBJFXttibuxc7AZf8GKSnxAwR1S4WVW', level: 20376 };
// Operations of an upgraded account signed with named keys (For_auth), applied on Viennanet: an
// %add_key with its proof, signed by `default`; a transfer signed by the Ed25519 key it added;
// a transfer signed by an ML-DSA-44 key (whose signature has a prefix).
const NAMED = {
  addKey: { hash: 'ooGLP6HAzjUVnFK8V88LU4AmwY3QFkXMf7zYc7v6rxFfubatAP5', level: 22113 },
  sendNamed: { hash: 'op158qrS1oopLq6GQhbmCvcJYoZydM7vwCKCVUprQc8b71Aujrg', level: 22115 },
  sendMldsa: { hash: 'ooAXHLVMRVQr1jytfscFwJdUxK5bmWXj6L3KhaRkLvn57757Ch1', level: 22121 },
};
// A tza account created on Viennanet (an Init_account with its keyring of an Ed25519 `default`
// and an SLH-DSA `rescue_key`, each with its proof, signed by name by `default` carrying the hash
// of that keyring), then a transfer it made, signed by `default`.
const TZA = {
  init: { hash: 'opRLo54xfte2BTWYhE9jgo8cBMav4sEVrDKC3wQyNdkMyH5NshG', level: 23524 },
  send: { hash: 'opacWBjxE1c4revgUTPhHwLcXPnKwv3gV5qfw8Erv4P4L8iDKGt', level: 23528 },
};

const hex = (b) => Buffer.from(b).toString('hex');
async function rpc(path, body) {
  const r = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }
  );
  const text = await r.text();
  if (!r.ok) throw new Error(`${path}: ${r.status} ${text.slice(0, 500)}`);
  return JSON.parse(text);
}
const normalize = async (data, type) =>
  (await rpc(`${BLOCK}/helpers/scripts/normalize_data`, { data, type, unparsing_mode: 'Readable' }))
    .normalized;
const pack = async (data, type) =>
  (await rpc(`${BLOCK}/helpers/scripts/pack_data`, { data, type })).packed;
const chainId = await rpc(`${RPC}/chains/main/chain_id`);
const protocol = (await rpc(`${BLOCK}/protocols`)).protocol;
async function runCode(parameter, code, input, storage) {
  const r = await rpc(`${BLOCK}/helpers/scripts/run_code`, {
    script: [
      { prim: 'parameter', args: [parameter] },
      { prim: 'storage', args: [storage.type] },
      { prim: 'code', args: [code] },
    ],
    storage: storage.value,
    input,
    amount: '0',
    chain_id: chainId,
  });
  return r.storage;
}

// An SLH-DSA-SHA2-128s key from a fixed seed, and a deterministic signature of a fixed message
// (the hedged signing of Octez differs only in its randomness: the node checks both alike).
const seed = Uint8Array.from({ length: 48 }, (_, i) => i);
const { publicKey, secretKey } = slh_dsa_sha2_128s.keygen(seed);
const message = new TextEncoder().encode('octez.js: SLH-DSA reference vector');
const signature = slh_dsa_sha2_128s.sign(blake2b(message, { dkLen: 32 }), secretKey, {
  extraEntropy: false,
});

const keyBytes = '05' + hex(publicKey);
const slpk = (await normalize({ bytes: keyBytes }, { prim: 'key' })).string;
const slsig = (await normalize({ bytes: hex(signature) }, { prim: 'signature' })).string;
const tz6 = (
  await runCode(
    { prim: 'key' },
    [
      { prim: 'CAR' },
      { prim: 'HASH_KEY' },
      { prim: 'SOME' },
      { prim: 'NIL', args: [{ prim: 'operation' }] },
      { prim: 'PAIR' },
    ],
    { bytes: keyBytes },
    { type: { prim: 'option', args: [{ prim: 'key_hash' }] }, value: { prim: 'None' } }
  )
).args[0];
const checked = await runCode(
  {
    prim: 'pair',
    args: [{ prim: 'key' }, { prim: 'pair', args: [{ prim: 'signature' }, { prim: 'bytes' }] }],
  },
  [
    { prim: 'CAR' },
    { prim: 'UNPAIR' },
    { prim: 'DIP', args: [[{ prim: 'UNPAIR' }]] },
    { prim: 'CHECK_SIGNATURE' },
    { prim: 'NIL', args: [{ prim: 'operation' }] },
    { prim: 'PAIR' },
  ],
  {
    prim: 'Pair',
    args: [{ string: slpk }, { prim: 'Pair', args: [{ string: slsig }, { bytes: hex(message) }] }],
  },
  { type: { prim: 'bool' }, value: { prim: 'False' } }
);
if (checked.prim !== 'True') throw new Error('the node does not accept the SLH-DSA signature');

// The upgrade of Viennanet: its operation, its parameter, and the readable forms the node gives.
const ops = await rpc(`${RPC}/chains/main/blocks/${UPGRADE.level}/operations/3`);
const op = ops.find((o) => o.hash === UPGRADE.hash);
const reveal = op.contents.find((c) => c.kind === 'reveal');
const call = op.contents.find((c) => c.kind === 'transaction');
const upgradeType = {
  prim: 'pair',
  args: [{ prim: 'key' }, { prim: 'pair', args: [{ prim: 'signature' }, { prim: 'signature' }] }],
};
const readable = await normalize(call.parameters.value, upgradeType);
// The node gives the right comb of the pair flat: Pair key proof acknowledgment.
const flat = (v) =>
  Array.isArray(v)
    ? v
    : v.args.flatMap((a, i) => (i === v.args.length - 1 && a.prim === 'Pair' ? flat(a) : [a]));
const [rescueKey, rescueProof, acknowledgment] = flat(readable);
const statement =
  `Tezos: upgrade account ${call.source} on chain ${chainId} to a stateful account with rescue ` +
  `key ${rescueKey.string}. The rescue key cannot recover a lost key. It can be used to recover ` +
  `the funds of this account if the network deprecates an insecure signature scheme.`;
const keyring = await rpc(
  `${RPC}/chains/main/blocks/${UPGRADE.level}/context/contracts/${call.source}/authenticator_keys`
);
const authenticatorHash = await rpc(
  `${RPC}/chains/main/blocks/${UPGRADE.level}/context/contracts/${call.source}/authenticator_hash`
);

// Each named-key operation as applied, with the keyring of its account just before it.
const namedKey = {};
for (const [name, { hash, level }] of Object.entries(NAMED)) {
  const found = (await rpc(`${RPC}/chains/main/blocks/${level}/operations/3`)).find(
    (o) => o.hash === hash
  );
  const source = found.contents[0].source;
  namedKey[name] = {
    hash,
    level,
    branch: found.branch,
    contents: found.contents.map(({ metadata: _metadata, ...c }) => c),
    signature: found.signature,
    keyring: await rpc(
      `${RPC}/chains/main/blocks/${level - 1}/context/contracts/${source}/authenticator_keys`
    ),
  };
}

// The tza account's operations as applied, its keyring and hash after its creation, and the node's
// forging of its Init_account.
const tza = {};
for (const [name, { hash, level }] of Object.entries(TZA)) {
  const found = (await rpc(`${RPC}/chains/main/blocks/${level}/operations/3`)).find(
    (o) => o.hash === hash
  );
  const contents = found.contents.map(({ metadata: _metadata, ...c }) => c);
  tza[name] = { hash, level, branch: found.branch, contents, signature: found.signature };
}
{
  const source = tza.init.contents[0].source;
  tza.account = source;
  tza.keyring = await rpc(
    `${RPC}/chains/main/blocks/${TZA.init.level}/context/contracts/${source}/authenticator_keys`
  );
  tza.authenticatorHash = await rpc(
    `${RPC}/chains/main/blocks/${TZA.init.level}/context/contracts/${source}/authenticator_hash`
  );
  tza.unsignedHex = await rpc(`${BLOCK}/helpers/forge/operations`, {
    branch: tza.init.branch,
    contents: tza.init.contents,
  });
}

const fixture = {
  provenance: { rpc: RPC, protocol, chainId, generator: 'scripts/generate-vienna-fixtures.mjs' },
  slhdsa: {
    seed: hex(seed),
    publicKey: slpk,
    publicKeyBytes: hex(publicKey),
    publicKeyHash: tz6.string,
    secretKeyBytes: hex(secretKey),
    packedKey: await pack({ string: slpk }, { prim: 'key' }),
    packedKeyHash: await pack({ string: tz6.string }, { prim: 'key_hash' }),
    message: hex(message),
    signature: slsig,
    signatureBytes: hex(signature),
    packedSignature: await pack({ string: slsig }, { prim: 'signature' }),
  },
  upgrade: {
    operation: UPGRADE.hash,
    level: UPGRADE.level,
    chainId,
    account: call.source,
    publicKey: reveal.public_key,
    rescuePublicKey: rescueKey.string,
    rescueProof: rescueProof.string,
    acknowledgment: acknowledgment.string,
    statement,
    packedStatement: await pack({ string: statement }, { prim: 'string' }),
    parameter: call.parameters,
    keyring,
    authenticatorHash,
  },
  namedKey,
  tza,
};
console.log(
  '// Reference vectors of protocol Vienna, from a Viennanet node and its chain. Public test keys,\n' +
    '// never use for real funds. Regenerate with scripts/generate-vienna-fixtures.mjs.\n' +
    `export const vienna = ${JSON.stringify(fixture, null, 2)} as const;`
);
