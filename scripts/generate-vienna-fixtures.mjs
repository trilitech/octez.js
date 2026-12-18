// Reference vectors of protocol Vienna (stateful accounts, SLH-DSA, BLS48-581), taken from a Viennanet node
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

// A BLS48-581 (tz7) key and a signature by it, from Octez's own reference vectors
// (src/lib_bls48_581_signature/test/reference, MIT, Nomadic Labs: KeyGen of 32 bytes 00..1f, and
// the proof-of-possession scheme's signature of "Tezos tz8"). Viennanet keeps tz7 keys out of
// Michelson values (tz7_account_disabled: no HASH_KEY, PACK or CHECK_SIGNATURE), but its
// normalize_data still reads and writes their binary and Base58Check forms.
const BLS48 = {
  secretKeyBytes:
    '8c1681f408d7f7eec460874cbd5ccaaa123850763fa647cc836ea4c6bc264cfd5f12b79f7f304c4acbd46e4ba7a3a9ba0f5c7ea7996c6d388dffc4ab23a0b63609',
  publicKeyBytes:
    'abe36786ff8868d43912c31c4fc0102c352d0bd004aed52018e13855fadc6383d74e1f113a242b27585f47297f66edb34c1250df59b53cdfac9526be2e731b7dc0cc1674403b1eb18d',
  message: '54657a6f7320747a38',
  signatureBytes:
    'a65e88c01c2ad2fba7a6f9b22e39c8e0cee84f9360516886bace1d878e63b621778d61e4ee74b8ef45d6871ee36ceef80bbaf40615a7ababdf24a11432e46772157a0315870a34acf110e9219f526c7d1d3ab9d1cd74c37a35fc772747c02c12815df5fb19cc044c71845c1738109660cc8baa1e0bb96fe752e5f10b20700a749f5efa87a514e13d235eb11cf4cd4788ae59106c1d84cb87160220414cc763a9de15e405d41837f0345c1c796f16cbd2d9e364da686ac85cf7a832e215529dc389bb9f1c20537d62513fe53ab827214a6752e4f84bcbb9fc449efc047d9f15ef6b20b1da653611106d83a2d6a8c9a96015d0087fb85414441472cdda1314d783d53155bd94ba57f56eec232eaad649d9cd8f794173651d2fc74c24222e688a2b8a8d3344040d3691c99a973d48d07291f9954d78db9244b066b741d0ca157a58aac924ab711de7eee18f4f0a17eb64ce0b48db1d1f9d12abba86ce0abe14e0c113a55e04a00d511751d80952d009b13c0ee11438623def418095a8ca577ac090bbd570b054dc077283c86fd22a1aea9f640a473988b4a99432ac2948f137ea4da20190be64d51060d01af46f5a57fc6ba56843aa506109a71da71585656db4ded72728328b56e3c7d74d20efa49d7efd4b8682407810e6a79797202b74d56caf53d89bed5a9e11acff0ece5348de7e3bcfa3404e53328ba7721a68fe261d050b433d1e0ba201f3fd1dd931bb204120292ca1725c9214c71926af530f66456c97e3a9aab293efc095a4b78280b9e3d5b5df077f61530bfa84052e97992b7d3b43f8cad6087255777d',
};
const bls48PublicKeyHashBytes = hex(
  blake2b(Buffer.from(BLS48.publicKeyBytes, 'hex'), { dkLen: 20 })
);
const optimized = async (data, type) =>
  (
    await rpc(`${BLOCK}/helpers/scripts/normalize_data`, {
      data,
      type,
      unparsing_mode: 'Optimized',
    })
  ).normalized;
const b8pk = (await normalize({ bytes: '07' + BLS48.publicKeyBytes }, { prim: 'key' })).string;
const tz7 = (await normalize({ bytes: '07' + bls48PublicKeyHashBytes }, { prim: 'key_hash' }))
  .string;
const b8sig = (await normalize({ bytes: BLS48.signatureBytes }, { prim: 'signature' })).string;
// PACK of a bytes literal: 0x05 0x0a, the length on 4 bytes, the bytes (here the node's own
// optimized forms, as PACK writes them).
const packBytes = (b) => '050a' + (b.length / 2).toString(16).padStart(8, '0') + b;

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

// The node's forging of consensus and companion key updates to the tz7 key by the upgraded account
// (as a baker would), with a proof (Vienna requires one for every key: the signature above stands
// in, as forging does not check it).
const bls48Updates = {};
for (const kind of ['update_consensus_key', 'update_companion_key']) {
  const operation = {
    branch: tza.init.branch,
    contents: [
      {
        kind,
        source: call.source,
        fee: '1000',
        counter: '1',
        gas_limit: '1000',
        storage_limit: '0',
        pk: b8pk,
        proof: b8sig,
      },
    ],
  };
  bls48Updates[kind] = {
    operation,
    forged: await rpc(`${BLOCK}/helpers/forge/operations`, operation),
  };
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
  bls48: {
    publicKey: b8pk,
    publicKeyBytes: BLS48.publicKeyBytes,
    publicKeyHash: tz7,
    secretKeyBytes: BLS48.secretKeyBytes,
    packedKey: packBytes((await optimized({ string: b8pk }, { prim: 'key' })).bytes),
    packedKeyHash: packBytes((await optimized({ string: tz7 }, { prim: 'key_hash' })).bytes),
    message: BLS48.message,
    signature: b8sig,
    signatureBytes: BLS48.signatureBytes,
    packedSignature: packBytes((await optimized({ string: b8sig }, { prim: 'signature' })).bytes),
    updates: bls48Updates,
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
