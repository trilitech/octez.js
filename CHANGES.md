# Changes

Developer changelog for octez.js, kept between releases.

- Every pull request with a user-visible change adds a line under **Unreleased**, in the matching
  section: `- **<package>**: <what changed, for the user> (#<PR>)`.
- **Internal** is for changes no user sees (CI, tests, tooling). These stay out of the public
  release notes.
- At a stable release, write the public release notes (`website/src/pages/changelog.mdx` and the
  GitHub Release) from **Unreleased**. Then rename it to `vX.Y.Z (YYYY-MM-DD)`, drop its empty
  sections, and add a fresh, empty **Unreleased** with the same five sections above it.

Releases up to v25.0.0 are described in the
[release notes](https://octez-js.tezos.com/changelog/).

## Unreleased

### Breaking changes

- **rpc**: the signature of an operation (`OperationObject.signature`, `OperationEntry.signature`)
  is now `OperationSignature`: a Base58Check string, or a named-key signature
  (`NamedKeySignature`) on the operations of stateful accounts. Code which reads it as a string
  must handle the object.
- **octez.js**, **local-forging**, **rpc**, **utils**: `init_account` follows protocol Vienna, as
  its Viennanet node forges and applies it: its keyring is `initial_keyring`, every key with its
  proof of possession for the tza address (`Pair name (Pair key proof)` in binary,
  `initialKeyring` in utils), with a `default` key and an SLH-DSA `rescue_key`; there is no
  `bls_proofs`, no `set_rescue_key` (`withSetRescueKey`, `proveKeyringBlsKeys`,
  `keyringBlsProofs` and `NamedKey.blsProof` are gone: a BLS key gives its `proof` like any
  other), and the batch creating a tza account is always signed by name, carrying the hash of the
  keyring it installs.

### Features

- **octez.js**, **local-forging**, **rpc**, **utils**, **michel-codec**, **michelson-encoder**,
  **signer**: stateful accounts of protocol Alpha. Byte for byte as Octez:
  - tza addresses (`tza...`, binary tag `0xff`) as user accounts and Michelson addresses, and
    FAEST-128f keys, key hashes (`tz7`) and multipart signatures (`fasig...`), and SLH-DSA keys
    of the twelve parameter sets (`SLpk1`, `SLpk3`, `SLpk5`: the tag of the parameter set, then
    the key), key hashes (`tz6`) and signatures (`SLsig1s` to `SLsig5f`, by length); octez.js
    decodes, encodes and hashes them but does not sign or verify with FAEST or SLH-DSA keys
    (`SLHDSAPublicKey` in signer, `SLHDSA_PARAMETER_SETS` in utils);
  - named-key signatures (`For_auth`): `forAuthSignedSuffix`, `forgeSignedOperation` and
    `parseSignedOperation` in local-forging; octez.js signs every manager operation of a stateful
    account with the key of its keyring which is the key of the signer, simulates it with a dummy
    named-key signature (as octez-client) and prices its larger signature; it signs the ballot or
    proposals of a stateful delegate plainly while its `default` key is the key of its address,
    with a named-key signature otherwise, and the batch which creates a tza account plainly by its
    `default` key, with a named-key signature without authenticator hash by another key
    (`getOperationSigning`); `StatefulAccountSigner` signs for a tza account,
    or for an account whose keys were rotated, optionally under a key name; a `keyName` on a
    transfer, a contract call (`send`) or a batch (its operations or `send`) overrides it;
  - the operations `init_account` (tag 116) and `set_rescue_key` (tag 117): types, forging,
    `withInitAccount` and `withSetRescueKey` on batches;
  - proofs of possession of the BLS keys of keyrings: `bls_proofs` of an `init_account` (one per
    BLS key, in key order), and the entries `pair string key (option %bls_proof signature)` of
    `%set_keys` and `%add_key`; a BLS key carries its proof in `NamedKey.blsProof`, and
    `proveKeyringBlsKeys` (octez.js) has a signer sign the proofs of its own BLS keys (the batch
    of an `init_account` does so for the key of its signer); `keyringBlsProofs` and
    `isBlsPublicKey` in utils;
  - keyrings, tza addresses, the upgrade of an account and rescue keys in utils:
    `computeTzaAddress`, `computeAuthenticatorHash`, `keyringStorage`, `setKeysParameter`,
    `addKeyParameter`, `removeKeyParameter`, `upgradeConsentStatement`, `packUpgradeConsent`,
    `verifyUpgradeConsent`, `upgradeParameter` (the call to the upgrader at
    `KT1UpgradeToStatefuLAccountNow2YZN5k`), `rescueKeyProofMessage` and `verifyRescueKeyProof`
    (LMS, RFC 8554);
  - the RPCs `getAuthenticatorHash`, `getAuthenticatorKeys`, `getRescueKey`,
    `getUpgraderContractHash` and `isRescueKeyProvisioned` (optional in `RpcClientInterface`), and
    the constants `stateful_account_required`, `stateful_account_required_for_delegates` and
    `legacy_implicit_creation_disabled`.
  - Not supported yet: generating an LMS rescue key and signing its proof of possession (octez.js
    takes the public key and the proof, and verifies them), building the witness of the view
    `%authenticate_manager`, and signing with FAEST or SLH-DSA keys.

### Fixes

### Dependencies

### Internal

- Octez reference vectors of stateful accounts (`test-fixtures/stateful-accounts.ts`), generated
  by `scripts/generate-stateful-account-fixtures.mjs` from an octez-client of protocol Alpha.

## v26.0.0 (2026-12-03)

### Breaking changes

- **rpc**: `RpcClientInterface` now requires `aggregatePublicKeys`, `checkProof`,
  `aggregateSignatures` and `thresholdSignatures`. Custom RPC client implementations must add them
  to keep compiling; `aggregateProofs` is optional (#160, #161).
- **utils**: `isValidAddress`, `isValidContractAddress`, `isValidPublicKey` and
  `isValidOperationHash` now return the type predicate `value is string` instead of `boolean`.
  Runtime behaviour is unchanged, but an argument already typed `string` is narrowed to `never`
  when the check fails, which can break compilation of code that still uses it there (#160).
- **utils**: `getEthereumAlias` returns a new, recoverable alias for tz1, tz2 and tz3 addresses
  (RFC-26051): the `CREATE2` address of a rescue account bound to the public key hash, the same on
  every EVM chain. Funds sent to it by mistake on another EVM chain can be recovered with the Tezos
  key. Aliases computed with an earlier version no longer match for these addresses. tz4, tz5 and
  KT1 aliases, and `getTezosAlias`, are unchanged. On a Ganesha (Etherlink 7) network, use
  `getEthereumAlias(address, 'ganesha')` from `@tezos-x/octez.js-tezosx` (#152).
- **michel-codec**: the Michelson parsers reject trailing tokens after the expression. Michelson
  code or data with, for example, an extra closing brace now fails to parse instead of being
  silently truncated, also when passed as a string to `contract.originate`.
  `Parser.parseMichelineExpression` also parses an unparenthesized top-level application such as
  `Pair 1 2` like `parseData` does (#177).

### Features

- **octez.js**, **local-forging**, **michel-codec**: support protocol 026 Ushuaia2 (`PtUSHuaiA`),
  which is now the default protocol for local forging and Michelson validation (#181).
- **octez.js**: wallet API support for smart rollup operations: `smartRollupOriginate`,
  `smartRollupAddMessages` and `smartRollupExecuteOutboxMessage` on `Tezos.wallet`, the matching
  `withSmartRollup*` methods on wallet batches, and `rollupAddress()` on the origination operation
  (#161).
- **dapp-wallet**, **wallet-connect**: map the smart rollup operations above to wallet requests
  (#161).
- **octez.js**: smart rollup origination accepts a `whitelist` of public key hashes for private
  rollups (#161).
- **octez.js**: detached signing. `Tezos.prepareFor(identity)` prepares operations for an account
  whose key is held elsewhere; `toSignable`, `attachSignature` and `inject` carry the operation to
  an external signer and back (#160).
- **octez.js**, **rpc**: paginated big-map value reads: `getValuesPage`, `listValues` and
  `isEmpty` on big-map abstractions (pages of up to 1000 values, 100 by default),
  `getBigMapValuesPageByID`, `listBigMapValuesByID` and `isBigMapEmptyByID` on the contract
  provider, and `RpcClient.getBigMapValuesPage`. Invalid page options throw
  `InvalidBigMapParameterError` (#161).
- **rpc**: BLS shell endpoints: `aggregatePublicKeys`, `checkProof`, `aggregateSignatures`,
  `thresholdSignatures` and `aggregateProofs` (#160, #161).
- **signer**: `provePossession` accepts an aggregate public key to produce a proof of possession
  for it (#161).
- **signer**: BIP39 mnemonic helpers: `generateMnemonic`, `entropyToMnemonic`,
  `mnemonicToEntropy` and `deriveKeyFromMnemonic`, which derives key material without creating a
  signer. `InvalidMnemonicError` is exported (#160).
- **utils**: `getPublicKeyHashFromPublicKey`, a readable alias of `getPkhfromPk` (#160).
- **local-forging**, **ledger-signer**, **octez.js**: more symbols exported from the package
  entry points: local-forging errors and the Michelson codec, ledger-signer errors and helpers,
  and the wallet batch and increase-paid-storage operation classes (#160).
- **sapling**: opt-in randomized output order. `outputOrder: 'randomized'` in the contract details
  makes the default transaction builder shuffle the outputs, private change included, before
  signing, so change is no longer always the last output. The default, `'preserve'`, keeps the
  current order. An unknown value throws the exported `InvalidSaplingOutputOrderError` (#164).
- **http-utils**: `HttpBackend.createRequestBytes` fetches a binary response with a bound on its
  size, and request options accept a caller `signal` to cancel a request (#177).
- **sapling**: `SaplingTransactionBuilder` and `SaplingForger` are exported, with their input and
  transaction types, to build Sapling transactions with custom bound data for contracts other than
  the shielded-tez one; `createShieldedTx` also accepts bound data (#177).
- **michel-codec**: BLS12-381 public keys (`BLpk…`) can be packed, unpacked and validated as `key`
  values; decoding a key or key hash rejects trailing bytes (#177).
- **contracts-library**, **core**, **sapling**, **timelock**: the package `VERSION` constant is
  exported, as in the other packages (#177).
- **tezosx**: new optional package `@tezos-x/octez.js-tezosx` (beta), with the unsigned Tezos X
  cross-runtime call builders and exact amount conversions. It validates calls offline against
  the pinned kernel (destinations, entrypoint names, Michelson strings, callbacks). It ports the
  tezosx package of Taquito, which adapted these builders from our `utils/tezosx` (#177).
- **utils**: the Tezos X cross-runtime helpers (`buildMichelsonToEvmCall`,
  `buildEvmToMichelsonCall`, their types, errors and constants) are deprecated in favour of the
  exports of the same name in `@tezos-x/octez.js-tezosx`, and will be removed in a future major
  release. The new package is not a drop-in replacement: its error classes are distinct, its
  types differ and its validation is stricter (#177).
- **tezosx**: `getEthereumAlias(address, kernel)` and `getTezosAlias(address)` derive cross-runtime
  aliases offline; `kernel` selects the Etherlink formula (`ganesha` or `horus`). The functions of
  the same names in `@tezos-x/octez.js-utils` are unchanged (#183).
- **tezosx**: `buildEvmAliasMaterialization` and `buildTezosAliasMaterialization` prepare the
  unsigned calls that create (materialize) a cross-runtime alias on an Etherlink Horus kernel: an
  EVM gateway transaction for the alias of a Tezos account, or a gateway transfer for the KT1 alias
  of an EVM account (#183).

### Fixes

- **octez.js**: `setProvider({ rpc })` now also moves the default read provider to the new RPC.
  An explicitly set read provider is left as it is (#160).
- **octez.js**: subscriptions and confirmations recover better from RPC errors: overlapping
  polls no longer cancel a slow block read, failed head and reference-block reads are retried,
  and closing a subscription stops its retries (#160).
- **octez.js**: `PollingSubscribeProvider` polls the head's block hash and fetches the full block
  only when the head changes, which cuts RPC traffic for subscriptions and confirmations (#160).
- **octez.js**: event subscriptions no longer throw on operations without metadata (#160).
- **rpc**: `RpcClientCache` cancels expiry timers when entries are replaced, expire or are
  cleared, so cached entries no longer keep a Node process alive. Failed requests are evicted at
  once instead of staying cached for the whole TTL (#160).
- **http-utils**: native fetch failures in Firefox and WebKit are recognised as transport
  errors and retried like other network failures. An error response whose body cannot be read
  keeps its HTTP status (#160, #161).
- **local-forging**: decoding rejects truncated or out-of-bounds input with
  `OperationDecodingError` instead of reading past the end (#160).
- **michel-codec**: `Parser.parseJSON(null)` throws a descriptive `TypeError` (#160).
- **michelson-encoder**: optional lambdas given as a single-instruction sequence are encoded
  intact (#160).
- **sapling**: memo length is checked in UTF-8 bytes, as the contract counts it, rather than in
  characters. A failure to read the parameter files is reported as a `SaplingParamsError` with
  code `SAPLING_PARAMS_FETCH_FAILED` (#160).
- **timelock**: proof hashing pads integers the way Octez does, so proofs match Octez's (#161).
- **http-utils**: the request timeout now also covers reading the response body, so a server that
  sends headers and then stalls fails with `HttpTimeoutError` instead of hanging. Errors while
  reading a successful body, including JSON parse errors, are thrown as they are, without being
  wrapped or retried (#164).
- **dapp-wallet**: a native Node `import` of the package or of its `/types` subpath now loads the
  CommonJS build, so the package can be imported without a DOM. Using the wallet still needs a
  browser: in plain Node, creating it fails on the missing `localStorage`. `@types/chrome` is now a
  dependency, so consumers type-check the declarations without installing it themselves (#164).
- **tzip16**: IPFS metadata is verified against its CID (raw and dag-pb UnixFS, SHA-256/SHA-512) and
  `sha256://` URIs are checked before the metadata is returned; a mismatch is rejected. Without an
  explicit gateway, the next default gateway is tried after an HTTP error, a timeout, an integrity
  failure or invalid JSON. The default gateways are `ipfs.filebase.io` then `gateway.pinata.cloud`
  (`4everland.io` is dropped), and each gateway has a 10-second total deadline (#177).
- **http-utils**: a `Retry-After` longer than the request timeout is no longer waited for: the
  HTTP error is returned at once, so a caller with a deadline (such as the IPFS gateway fallback)
  can move on. Aborting a request through its `signal` also cancels a pending retry wait (#177).
- **local-forging**, **remote-signer**, **dapp-wallet**, **utils**: browser builds no longer depend
  on a global `Buffer` or on legacy polyfills. local-forging encodes and decodes Michelson strings,
  entrypoints and annotations with native UTF-8 handling (#177).
- **michelson-encoder**: `PairToken` counts nested pair fields from the generated schema's fields,
  and `ParameterSchema.hasAnnotation` reads them too (unwrapping an `option` root), so field
  indexes and annotation detection are correct for nested pairs (#177).
- **tzip16**: `getMetadata()` always returns the `sha256Hash` of the raw metadata, and
  `integrityCheckResult` is `true` when a `sha256://` hash or the handler (as the IPFS handler,
  through the new optional `Handler.integrityVerified`) verified it. The metadata envelope is cached
  per contract abstraction, and executing a storage view no longer modifies the cached view code
  (#177).
- **octez.js**: when the RPC node refuses to list big-map values (HTTP 401 or 403, as with the
  default Octez RPC ACL), `getValuesPage`, `listValues` and `isEmpty` reject with the new
  `BigMapValuesAccessDeniedError`, a `PermissionDeniedError` that explains the alternatives.
  `PermissionDeniedError` is re-exported by `@tezos-x/octez.js` (#177).
- **michel-codec**: `packDataBytes` and `unpackDataBytes` handle tz4 (BLS) addresses and key hashes,
  and an address with an entrypoint keeps every `%` after the first one in the entrypoint name
  (#177).
- **michel-codec**: `assertDataValid` accepts tz4 addresses and key hashes for the `address` and
  `key_hash` types (#177).
- **utils**: `getTezosOperationHash` rejects a non-string argument with `InvalidHexStringError`
  instead of a `TypeError` (#177).
- **octez.js**: installing a wallet provider (`setProvider({ wallet })` or `setWalletProvider`)
  discards the cached public key hash and public key of `Tezos.wallet`, so they are read from the
  new provider; reads already in flight keep the previous cache (#177).
- **local-forging**: `MichelsonValue` allows nested arrays, and `valueDecoder` and the other
  decoders return precise types, so their results can be used as michel-codec `Expr` values without
  casts (#177).
- **michel-codec**: data validation and binary encoding cover all address kinds (transaction, smart
  and ZK rollup addresses), check `contract` values and entrypoint name lengths (at most 31 bytes,
  no explicit `default`), bound `mutez` to its 63-bit range, and accept `sapling_transaction`,
  `chest` and `chest_key` bytes (#177).
- **michelson-encoder**: tokens validate and decode values as michel-codec does: chain ids,
  signatures and contracts given in binary form are decoded, numeric tokens (`int`, `nat`, `mutez`)
  and BLS, chest and Sapling tokens reject out-of-range or malformed values, and maps order their
  keys like the protocol. A new test checks the tokens against michel-codec (#177).
- **octez.js**: replacing the wallet provider of a context also discards the cached identity of
  `context.wallet`, not only of `Tezos.wallet` (#177).
- **michel-codec**: `assertDataValid` rejects sets and maps whose elements are not in the protocol
  order (bytes compare lexicographically, timestamps are in seconds) and empty integer literals.
  **michelson-encoder**: comparable tokens (timestamps, options, booleans, bytes, chain ids,
  signatures) order and decode like michel-codec. **utils**: `stringToBytes` no longer needs
  `Buffer` (#177).
- **local-forging**: parsing a smart rollup origination reads the whitelist within its declared
  length instead of consuming the rest of the operation, and an unknown public key hash tag raises
  `OperationDecodingError` (#177).
- **local-forging**: parsing reads BLS proofs of possession and the proposals of a `proposals`
  operation within their length prefixes, and rejects a proof whose length is not that of a BLS
  signature (#177).
- **signer**: deriving a secp256k1 or P-256 key from a mnemonic keeps the leading zero bytes of the
  secret key, so the exported key is the complete 32-byte scalar; `InMemorySigner.sign` no longer
  awaits a synchronous signature (#177).
- **sapling**: each output of a Sapling transaction gets its own randomly sampled commitment
  trapdoor, and each spent input its own spend key randomizer; previously a single value was reused
  within a transaction. It shipped in 25.0.2 and 25.1.0-rc.2 (#175,
  #176, #177).
- **http-utils**: `Retry-After` is parsed strictly, as integer seconds or one of the three HTTP-date
  forms; other values fall back to the exponential backoff. A delay above 30 seconds now returns the
  HTTP error of a rate limit (429) instead of being shortened to 30 seconds and retried early; a
  gateway error (502, 503 or 504) ignores such a delay and is retried after the backoff (#183).
- **http-utils**: a retried error response (HTTP 429, 502, 503 or 504) is no longer read before the
  retry: its body is discarded, so a slow or large error body does not delay the retry or count
  against the attempt timeout (#183).
- **michel-codec**: `unpackData` and `unpackDataBytes` decode packed data in one pass; deeply nested
  values no longer take time that grows with each level of nesting. Invalid input is still rejected,
  possibly with a different error (#183).
- **michel-codec**, **utils**: Base58 decoding rejects oversized input before decoding it. In utils,
  a string longer than the longest known prefixed identifier fails at once with an invalid length
  error. In michel-codec, a string longer than the requested identifier types is treated as an
  invalid identifier, and the Base58 decoder now rejects characters that sort before `1` (such as
  `0`, `/` or a space) instead of decoding them (#183).
- **michel-codec**, **local-forging**: encoding Michelson with a primitive name that is not a
  registered Michelson primitive (for example `toString` or `__proto__`) throws
  `UnexpectedMichelsonValueError` in local forging, and a `TypeError` in `packData`, instead of
  producing wrong bytes (#183).
- **octez.js**: reading `consumedGas` of an operation, or computing the `totalGas` of a wallet
  operation receipt, no longer changes the global `BigNumber` configuration of the application
  (decimal places and rounding mode) (#183).
- **octez.js**: the `confirmation()` of Contract API operations checks that the block including the
  operation is an ancestor of each new head, reading missed levels by ancestry of the head. After a
  reorganization that drops the operation, it waits for the operation to be included again. If the
  confirmation times out first, it rejects with the new `OperationReorgError` when the chain of the
  last head was searched back to the operation's branch (at most 120 blocks) without finding it, and
  with `ConfirmationTimeoutError` otherwise (#183).

### Dependencies

- **signer**, **utils**: `@noble/curves` 2.4.0 (was 1.x) (#161).
- **signer**, **utils**, **sapling**, **timelock**, **ledger-signer**: `@noble/hashes` 2.4.0
  (#161).
- **signer**, **sapling**: `@scure/bip39` 2.4.0 (#161).
- **signer**, **sapling**, **timelock**: `@stablelib/nacl` 2 (#161).
- **utils**: `bs58check` 4, which ships its own types; `@types/bs58check` is no longer needed
  (#161).
- **dapp-wallet**: octez.connect 5.0.5 (was 5.0.4) (#172).
- **ledger-signer**, **remote-signer**, **timelock**, **local-forging**: unused dependencies removed
  (`@tezos-x/octez.js` from ledger-signer, remote-signer and timelock; `@tezos-x/octez.js-signer`
  and `@tezos-x/octez.js-utils` from timelock), and `@tezos-x/octez.js-rpc` moved from a dev
  dependency to a dependency of local-forging (#177).
- **local-forging**: `buffer` and `fast-text-encoding` removed. **dapp-wallet**: `util` removed.
  **utils**: `typedarray-to-buffer` removed (#177).

### Internal

- Backport of Taquito `0066d5b7..d24dfebc`, one commit per upstream commit (#160, #161).
- Packages are built with TypeScript 6 (#160).
- CI: Firefox and WebKit runs of the browser HTTP tests (#160), `typecheck:tests` and packed-package
  consumer checks on Node 22 and 24 (#161). `bundle-webpack` runs on Node 22 (#157).
- Integration-test keygen retries HTTP 500, 502, 503 and 504 (#160).
- Website on astro 7 and vite 8 (#157).
- Backport of Taquito `d24dfebc..24d68fb7`, one commit per upstream commit (#164).
- CI: `build-lint-docs-unit` and the http-utils tests also run on Node 26, and the README lists Node
  26 LTS as supported (#164).
- Fix some remaining places in the README and docs to emphasize the separation between Taquito and octez.js, so that ECAD Labs is still credited for their work (#174).
- Backport of Taquito `a7694e10..4fcdb541` (up to v25.2.0-rc0), one commit per upstream commit
  (#177).
- CI: the release workflow opens its post-release sync PR against the branch it was dispatched
  from (`master` or a release branch), not against `main`, which this repository does not have
  (#177).
- CI: the synthetic-hash helpers of utils are checked as installed packages (CommonJS, native ESM,
  declarations, Chromium bundle) against pinned kernel vectors (#177).
- ESLint 10 with a flat `eslint.config.mjs` and `typescript-eslint` 8, and an opt-in
  `typecheck:tests:native` script that typechecks the tests with TypeScript 7 (#177).
- `npm run check:terminology` lists "implicit account" and "originated account" in the docs and
  TypeDoc comments (#185).

## v25.0.1 (2026-11-13)

### Dependencies

- **dapp-wallet**: octez.connect 5.0.5 (was 5.0.4) (#171).
