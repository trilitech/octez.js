# octez.js — context for Claude agents

## What this repo is

`octez.js` is a **fork and rebrand of [Taquito](https://github.com/ecadlabs/taquito)**, the
TypeScript SDK for Tezos. It is now maintained by **Nomadic Labs** under the **trilitech** GitHub
org. It is not a from-scratch project — most of its code, tests, and docs originate from Taquito
and were carried over via rename, not reimplementation.

- `origin` remote → `git@github.com:trilitech/octez.js.git` (this repo)
- `taquito` remote → `https://github.com/ecadlabs/taquito.git` (upstream, kept for tracking)
- License: **Apache-2.0**, unchanged from upstream. See `NOTICE` for the copyright chain
  (Nomadic Labs 2026 + ECAD Labs Inc. 2023) and explicit fork attribution.
- Monorepo tool: **Nx** + npm workspaces (`packages/*`, `example`, `integration-tests`, `website`).

## Naming: the rename is comprehensive but not 100% finished

Package/class names were mechanically renamed `taquito-*` → `octez.js-*` /
`@taquito/*` → `@tezos-x/octez.js-*` (e.g. `TaquitoProvider` → `OctezJsProvider`,
`TaquitoError` → `OctezJsError`). When touching naming:

- **Don't assume a `Taquito*` symbol you find is legacy cruft to "clean up" on sight.** Some are
  deliberate API-stability choices. Check history/intent before renaming public API surface —
  that's a breaking change and should be a conscious decision, not incidental to another task.
- A few known leftovers exist by design, not by accident (the deprecated `TAQUITO_HTTP_*` and
  `TAQUITO_OP_TRACE*` env var aliases, kept for backward compatibility until a planned removal —
  `OCTEZJS_*` is the supported prefix; a couple of `taquito.io` doc URLs). Don't silently "fix"
  these without flagging it — they're tracked, not forgotten.
- The Sapling WASM bindings dependency was migrated off the Taquito org: `packages/octez.js-sapling`
  now depends on `@tezos-x/sapling-wasm` (published from `github.com/trilitech/sapling-sdk`)
  instead of `@taquito/sapling-wasm`. As of this migration there are no remaining `@taquito/*` npm
  dependencies.

## Versioning tracks the Octez node release, not Taquito

- octez.js packages reset to **`1.0.0`** at fork time (`v0.9.0`, `v1.0.0`, `v1.1.0`, `v1.1.1`) and
  versioned independently for a while. As of **2026-09**, the policy changed: octez.js version now
  **tracks the Octez node's release version** (currently `25.0.0`), since this repo is maintained
  by Nomadic Labs alongside Octez itself and the alignment is deliberate.
- Taquito's own package version (`24.x`, `25.x`) is a **separate, unrelated number** that happens
  to overlap numerically with the current Octez line — that overlap is coincidence, not policy
  drift. **Never treat a Taquito version bump as something to mirror here** — only bump when the
  Octez node cuts a new release.
- **Never blindly cherry-pick Taquito's release-sync commits** (version bumps, lockfile
  regeneration, versioned-docs snapshots). They're taquito-version-numbered and don't apply.
- To bump the version: use `node scripts/sync-workspace-deps.js <version>` (sets root +
  every workspace package's `version` and syncs internal `@tezos-x/octez.js-*` cross-deps to the
  matching `^<version>` range) followed by `npm run version-stamp` (regenerates every
  `packages/*/src/version.ts`) and an `npm install --package-lock-only` to sync `package-lock.json`.
  This is the same sequence `release.yml` runs — don't hand-roll a version bump by editing
  `package.json` files directly.
- Every `packages/*/src/version.ts` is auto-generated (`// DO NOT MANUALLY EDIT`) via
  `npm run version-stamp` — don't hand-edit it; if it looks stale relative to `package.json`,
  regenerate it with the command above rather than patching the value by hand.
- Watch for local/remote git tag collisions: Taquito's own release tags (`v25.0.0`,
  `v25.0.0-rc.1`, etc., fetched via the `taquito` remote) live in the same local tag namespace as
  octez.js's real release tags (`v1.1.1`, and eventually `v25.0.0` of our own). Check
  `git ls-remote --tags origin` vs `git tag` before creating or pushing a release tag to avoid
  colliding with a same-named Taquito tag that only exists locally.

## Backporting from upstream Taquito — mandatory process

This repo pulls fixes from `taquito/main` deliberately and selectively, never by merge/rebase onto
it. When asked to look at upstream parity or backport something:

### ⚠️ MANDATORY HARD STOP — Taquito's `website/` went proprietary mid-fork

On **2026-02-10**, upstream commit **`60ff0dcddfa19f1c939df10f861aa28d7850daa7`**
(`docs: establish dual licensing for website and source code`, author Neil Mangan) changed
Taquito's licensing terms. This commit exists on `taquito/main` (and most other `taquito/*`
branches) but is **not** an ancestor of `origin/master` — octez.js forked before this change and
has never picked it up.

**What it did, concretely:**
- Added `website/LICENSE`: a proprietary, all-rights-reserved license for the entire `website/`
  directory and everything under it — "documentation, written content, tutorials, guides, images,
  graphics, logos, design assets, website source code (HTML, CSS, JavaScript, MDX, Astro, and
  related configuration files), and any other materials." Copyright ECAD Labs Inc.
- Rewrote `NOTICE` to add a "WEBSITE AND DOCUMENTATION EXCLUSION NOTICE" stating the Apache
  License, Version 2.0 does **not** apply to that directory.
- Rewrote `README.md` to describe Taquito as **dual-licensed**: source code under Apache-2.0,
  `website/` under a separate proprietary license with **no permission granted** to copy,
  distribute, modify, or create derivative works — commercial or non-commercial — without ECAD
  Labs' prior written consent.

**What this means for octez.js — read literally, not loosely:**
- Before this commit, all of Taquito was Apache-2.0 and safely portable. **From this commit
  forward, that is no longer true for anything under `website/` in `taquito/main`.** This isn't
  "be careful re-authoring docs" advice anymore — it is a license boundary. "Re-author instead of
  copying" is **not** a safe workaround either: paraphrasing or restructuring proprietary content
  you read from a NO-LICENSE-GRANTED source is still using content you have no rights to, and
  whether that's acceptable is a legal judgment call, not an engineering one.
- **Every file under `website/` in any `taquito/*` branch, at or after commit `60ff0dcdd`, is
  off-limits to cherry-pick, diff-and-port, copy, or derive-from by an agent, full stop.** This
  includes octez.js's own `website/` directory even though it's a separately-maintained,
  independently Apache-2.0-licensed tree — the risk is upstream content leaking in, not octez.js's
  own files.
- **octez.js's own `NOTICE` currently does not carry this exclusion** and still describes the
  whole project as Apache-2.0 with no `website/` carve-out. Whether octez.js's own `website/`
  needs a NOTICE/LICENSE change of its own (since it's independently authored, not obviously) is
  itself a legal question, not something an agent should decide.

**Required behavior:** if a task would involve reading `taquito/main`'s `website/` content for the
purpose of porting, diffing, "getting inspiration from," or otherwise transferring anything from it
into octez.js — or if a diff/backport task turns out to touch any file under `website/` on the
Taquito side — **stop immediately, do not perform the port, and surface exactly this finding
(commit hash, date, what's blocked) to the human** so they can decide how to proceed. Do not
resolve this ambiguity yourself, and do not silently skip it either — say so explicitly.

1. **Diff, don't merge.** Compare commit-by-commit / content-by-content against `taquito/main`.
   The fork was replayed, not merged, so git ancestry does not connect the two histories — use
   content comparison (normalizing brand tokens like `taquito`/`octez.js`/`ecadlabs`/`tezos-x`),
   not `git merge-base`-style ancestry checks, to find what's actually missing or diverged.
2. **Anything outside `website/` is still Apache-2.0** and follows the normal re-author-don't-copy
   care for prose vs. code described above — but `website/` itself is governed by the hard stop
   above, not by editorial judgment.
3. **A commit being unmerged upstream is not sufficient reason to port it.** Check whether:
   - it's purely mechanical version-bump/lockfile noise (skip),
   - it conflicts with independent fixes already made here (e.g. this repo already replaced a
     decommissioned mainnet RPC endpoint; Taquito's overlapping fix would collide),
   - it bundles an infra/CI-topology decision (e.g. retiring a testnet lane) that must be *this
     repo's own call*, not inherited just because upstream made it.
4. **CI lane decisions are independent.** octez.js may keep testnets (e.g. ushuaianet/weeklynet)
   active that Taquito has retired, or vice versa — this is a maintainer decision based on this
   repo's actual funded-key/infra access, never something to copy from upstream's CI file as-is.
5. When a cherry-pick *is* appropriate, keep the original `Co-Authored-By` trailer and do the
   `taquito-*` → `octez.js-*` path/name adaptation in the same commit.
6. **Pinpoint the upstream commits you port, with a git trailer.** Git ancestry cannot tell us
   which Taquito commits octez.js has (the fork was replayed), so the weekly sync tracker
   (issue #53, `.github/scripts/taquito-sync.mjs`) reads trailers to report "last backported" and
   how far behind we are. Put them in the last paragraph of the commit message, with the
   **full 40-character SHA** from `taquito/main`:
   ```
   Upstream-Commit: <sha of the Taquito commit that was ported or reworked>
   Upstream-Skipped: <sha of a Taquito commit reviewed and deliberately NOT ported>
   ```
   The tracker works on a **high-water mark**: the newest upstream commit named by any trailer
   means everything up to and including it is handled; only upstream commits *newer* than the
   mark count as pending. So:
   - A backport commit (cherry-pick, rework, or a re-done dependency refresh) **must** carry an
     `Upstream-Commit` trailer for the newest upstream commit it covers. Listing every older
     commit is unnecessary (a squashed backport may still list several, for traceability).
   - **The mark closes everything older.** Adding `Upstream-Commit` for commit Y declares every
     upstream commit before Y handled (ported, or consciously left out). The author of the PR is
     responsible for that: before adding the trailer, make sure each older pending upstream
     commit is backported, skipped, or escalated to a human. If you port only a later fix and
     want the older ones to stay visible as pending, don't add the trailer yet.
   - Use `Upstream-Skipped` only to move the mark past newest commits you deliberately do not
     port (version bump, a lane decision of our own, …) when nothing newer is being ported — on
     an empty commit if nothing else changes (`git commit --allow-empty`).
   - **`website/` commits always need a human decision first.** The hard stop above applies: an
     agent never decides on its own to skip, or to record as handled, a commit that touches
     `website/`. Surface it to the human; only after they decide may the trailer be added, by SHA
     only — never read or port its content. A **mixed** commit (`website/` plus other paths) must
     be escalated too: a skip trailer would also hide its non-website part.
   - Merge commits (`Merge pull request …`) need no trailer; reference the underlying commits.
   - Keep the `Co-Authored-By` trailer from rule 5 in the same block.
   - Git only reads the **last paragraph** of a message as trailers: no blank line between the
     `Upstream-*` lines and `Co-Authored-By`, and no prose after them. The tracker also scans the
     whole message and warns about a trailer git does not recognise, but don't rely on that.
   - Merge backport PRs with **rebase-merge**, never squash: a squash concatenates the commit
     messages as `* …` bullets and only the final paragraph stays a trailer block.
   - **Reverts:** the tracker reads whole messages, so reverting a backport leaves the original
     `Upstream-Commit` in history and the commit still counts as handled. If you revert one,
     say so in the PR and record it in the tracker issue by hand; don't expect the line to move.
   - Don't amend or rewrite history to add a missing trailer; add an empty
     `chore: record Taquito backport status` commit carrying it instead.

### Deliberate divergences from Taquito — don't "sync" these back

When re-doing an upstream dependency refresh (e.g. a "low-risk dependencies" commit), keep the
values below even if upstream's diff says otherwise, and say so in the commit body.

- **`vite` override in the root `package.json` is `8.x`, not Taquito's `7.x`.** Taquito pins
  `vite` to a 7.x release in `overrides` (originally a security-alert pin, `fdcce16b6`). octez.js
  moved the website to astro 7 (dependabot #156), which requires `vite ^8.3.5`, so the override
  is `8.3.5`. Downgrading it to 7.x makes the website build fail with
  `vite does not provide an export named 'transformWithOxc'`. Only raise it within 8.x. The
  related website pins (`@tailwindcss/vite`/`tailwindcss` ≥ 4.3, `vite-plugin-node-polyfills`
  ≥ 0.28, `@astrojs/markdown-remark` ^7) live in `website/`, which is off-limits to port from
  upstream anyway (see the hard stop above).
- **Internal `@tezos-x/octez.js-*` ranges follow our own version (`^25.0.0` today), never
  Taquito's.** Upstream dependency commits carry Taquito's internal ranges (`^25.1.0`, …) in
  their context; keep ours, and run `node scripts/sync-workspace-deps.js <our version>` if a range
  drifted.
- **http-utils keeps its broader retry policy.** We retry transient `429`, `502`, `503` and `504`
  on retriable requests, honour `Retry-After`, and treat the whole `/helpers/scripts/` family as
  retriable (`4da7ea5a3`, `698efc2cd`). Taquito only added `502/503/504` with an explicit endpoint
  list (`2e42c5a18`); we ported its error-body fallback and tests, not its retry rewrite. Tests
  asserting exact call counts for `429`/`503` (e.g. Taquito `f892c0117`) don't apply.
  Taquito's later GET-only `429` retry (`c7683166f`..`49563bb8a`, adapted from ours) was reworked
  onto our policy (D10 of the rc1 batch): we took its strict `Retry-After` parser, the error
  instead of a clamp above 30 s, no body read before a retry (bounded drain instead), timers
  cleared before waits and the abort wrapper. The error above the cap is for `429` only: on
  `502/503/504` (where upstream ignores `Retry-After`) a too-long delay is ignored and the backoff
  is used (review finding F10 of the rc1 batch). Our cap stays min(30 s, request timeout), so its
  tests using `new HttpBackend(100)` with long delays, or asserting that POST `429` is never
  retried, are adapted (POST cases use a path outside our allowlist).
- **Timelock seeds Miller-Rabin witnesses from the caller's `rng`** (`4fb1ea819`). Upstream tests
  with a scripted RNG must serve the extra 4-byte witness draws from the platform RNG (done in
  the `48e70b797` port).
- **Package-level divergences to keep in every port:** dapp-wallet uses
  `@tezos-x/octez.connect-*` (not `@ecadlabs/beacon-*`, so rename `@ecadlabs/beacon-*` imports to
  `@tezos-x/octez.connect-*`); sapling uses `@tezos-x/sapling-wasm` and our `octez-js-assets`
  parameter URLs (params source `'octez.js'`); `octez.js-utils` depends on
  `@tezos-x/octez.js-michel-codec` and `viem` for the Tezos X helpers (keep them in
  `package.json` and in its `rollup.config.ts` globals/externals).
- **ChatKit is kept** even though Taquito removed it (`8e56073e7`); see #159 for its status.
- **Integration-test keygen retries HTTP `500` too**, not only Taquito's `502/503/504`
  (`460a5b4ce`). The shadownet faucet returns `500` under concurrent load (`9a20994d7`). Timeouts
  stay fatal, as upstream: retrying a timed-out key request can orphan a funded key.
- **No `@noble/hashes` alias in the `webpack.config.js` files.** Taquito aliases
  `@noble/hashes/sha256$` to the root `node_modules/@noble/hashes/esm/sha256.js` (`d408b9a8d`).
  The bundles are byte-identical without it, and the path breaks once v2 is hoisted at the root.
  Don't port it back.
- **Beacon 4.9 is not ported** (batch 3, maintainer decision D1): the `@ecadlabs/beacon-*`
  4.9.0-ecad bumps and the Beacon SDK re-exports of `@taquito/beacon-wallet` (`157211d5b`,
  `a3f2ccf8b`, `fc0aeb670`, `452b6b2d4`, `6d562bc51`, `898df9bbc`, `07ea41f23`, and the next
  ones, `c41fedced`, `cbbe0cade`) are skipped until octez.connect provides the APIs. octez.connect
  ships a shared default WalletConnect `projectId` on purpose: don't port Taquito's text that
  calls the built-in `projectId` deprecated or a breach of the Reown terms.
- **`@tezos-x/octez.js-wallet-connect` is kept** although Taquito removed its package
  (`3db48f7d8`, D2). Keep its rows and entries (README catalog, `tsconfig.base.json`,
  `typedoc.json`, `tsconfig.typecheck-tests.json`, browser scenarios) when upstream lists change,
  and give it the same tooling bumps as the other packages (it moved to ESLint 10 with `2a255a3dd`).
- **Sapling stays on `Buffer`**: `638f9ca46` (native bytes) is skipped until
  `@tezos-x/sapling-wasm` returns `Uint8Array` like `@taquito/sapling-wasm` 0.3.0 (D4). Later
  upstream Sapling tests written for `Uint8Array` need a Buffer-based port, as for `c57e660c0`
  and `80d22c4f1` (taken from our release-branch ports).
- **Tezos X** (D3): `@tezos-x/octez.js-tezosx` ports Taquito's tezosx package, and the helpers
  of `utils/tezosx` are deprecated, not removed. Until they are removed, utils keeps `viem` and
  michel-codec, so the tezosx `package.spec.ts` and consumer checks don't assert that utils lacks
  them. The tezosx `package.json` metadata (repository, homepage, maintainers), `version.ts`
  and `@module` header are ours. The synthetic-hash helpers of utils are our original
  (`257d8e3be`, #113): keep them when upstream changes its adaptation, and port its tests only.
  The tezosx alias helpers (`getEthereumAlias(address, kernel)`, `getTezosAlias`) port our utils
  `src/alias.ts`; the utils functions stay and are not deprecated (D11 of the rc1 batch). Upstream
  NOTICE lines naming contributors or PRs are not taken. `@tezos-x/octez.js-tezosx` is not on npm
  yet: don't port upstream text about its published beta until it is.
- **Confirmation keeps our negative-level guard** (`19637da41`): when upstream changes the
  backfill of missed levels in `operations.ts`, start it at max(previous head + 1, 0). Since
  `cbb3e9e87`, test blocks need valid block hashes and predecessors (missed levels are read as
  `<head hash>~<n>`).
- **Taquito release syncs are skipped** (`chore: sync repo … after vX release`): our version
  follows the Octez node.
- **Rebranded test data stays rebranded**: when an upstream test hashes its `Taquito
  <https://taquito.io/>` metadata, keep ours (`octez.js <https://octez.js.io/>`) and recompute
  the expected hash. Data whose bytes are fixed by an external fixture (for example
  `'taquito 🐙 café'` in forging tests) stays as upstream.
- **Consumer scripts read npm ≥ 12 `pack --json` output** (an object, not an array); keep this
  when upstream adds a script that parses it.
- When you port such a commit minus a divergent line, record it with `Upstream-Commit` for the
  ported part, and state the left-out line in the body. If nothing else is ported, use
  `Upstream-Skipped`.
- Add new entries here when a future bump deliberately deviates from Taquito.

## CI state — read before assuming a workflow "should" run

Several `.github/workflows/*.disabled` files are **deliberately disabled**, not broken and
forgotten (some are redundant with `main.yml`, some need infra/secrets not yet provisioned, some
are superseded by a differently-named replacement). Before re-enabling, deleting, or "fixing" a
disabled workflow, read the workflow file itself and check `git log` on it for why it was turned
off, rather than assuming it's dead code. Known issue: `codeql-analysis.yml.disabled` targets
branch `main`, but the repo default branch is `master` — it will never trigger until that's fixed.

## Common commands

- `npm run build` — build all packages via Nx (excludes the website)
- `npm run test` — unit tests via Nx across packages (excludes integration-tests and website)
- `npm run lint` — package-catalog check + per-workspace lint
- `npm run integration-tests` — originates known contracts, then runs integration suite (needs
  funded test keys / network access — see `integration-tests/README.md` and `integration-tests/config.ts`)
- `npm run build-website` — full install + build + website build
- `npm run check:rebrand` — stale pre-rebrand names (see "Rebrand check" below)
- `npm run check:terminology` — "implicit account" and "originated account" in the docs (see
  "Account terminology in documentation" below)

## General rules for agents working in this repo

- Don't treat this as a greenfield project — when unsure why something looks the way it does,
  assume it's inherited from Taquito or a deliberate fork-time decision before assuming it's a bug.
- Don't introduce new `@taquito/*` npm dependencies. As of the sapling-wasm migration (see above),
  there are no accepted exceptions left.
- Never port, copy, or derive anything from `taquito/main`'s `website/` directory (see the
  mandatory hard stop above) — stop and ask a human instead.
- Don't bump package versions to match Taquito's version line.
- Flag, don't silently resolve, any inconsistency you find between this repo and Taquito that
  touches licensing, attribution, or the `NOTICE` file — those are legal/compliance-sensitive.
- **Account terminology in documentation.** In docs (website pages, READMEs, `CHANGES.md`,
  TypeDoc comments), write "user account" instead of "implicit account", and "smart contract"
  (or "smart contract account") instead of "originated account". This also applies to text
  ported from Taquito: reword it when porting. Before finishing a change that touches docs or
  TypeDoc comments, run `npm run check:terminology`: it lists every use of these terms, except
  a gloss such as "(sometimes called implicit account)". It is not run in CI.
- **Changelog.** A change users can notice (API, behaviour, breaking change, published
  dependency) adds a line under **Unreleased** in `CHANGES.md`, in its section, in the same PR.
  Notable CI, test and tooling changes may go under **Internal**. Don't edit
  `website/src/pages/changelog.mdx` between releases: production is deployed by hand from
  `master`, sometimes between releases for a docs fix, and would publish unreleased changes as
  released. That page only gets curated notes at release time.
- **Rebrand check.** Before finishing a change that adds or renames names, URLs, env vars or docs,
  run `npm run check:rebrand`. It lists stale pre-rebrand leftovers (`ecadlabs`, `taquito.io`,
  `@taquito/*`, `TAQUITO_*`, `Taquito*` identifiers, `ecadinfra` hosts). A new hit is either a
  miss to fix or a deliberate exception: add it to `scripts/rebrand-lint.allowlist.json` with a
  justification. Don't allowlist just to make it pass, and don't "fix" the known deliberate
  leftovers described in the naming section above. CI runs it as a non-blocking warning.
