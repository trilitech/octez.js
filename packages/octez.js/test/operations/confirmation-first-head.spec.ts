import { describe, expect, it, vi } from 'vitest';
import { BlockResponse } from '@tezos-x/octez.js-rpc';
import { Operation } from '../../src/operations/operations';
import { ForgedBytes } from '../../src/operations/types';
import { defaultConfigConfirmation } from '../../src/context';
import { b58Encode, PrefixV2 } from '@tezos-x/octez.js-utils';

// Test that a few blocks older than the head are scanned for confirming the
// inclusion of an operation. This can happen with fast chains.

describe('Operation.confirmation() — inclusion before first observed head (#62)', () => {
  const opHash = 'ood2Y1FLHH9izvYghVcDGGAkvJFo1CgSEjPfWvGsaz3qypCmeUj';

  // A valid block hash per level, since confirmation reads missed levels as ancestors of the
  // head's hash (`<hash>~<n>`) and checks each block's predecessor hash.
  const levelByHash = new Map<string, number>();
  const blockHash = (level: number) => {
    const hash = b58Encode(new Uint8Array(32).fill(level % 256), PrefixV2.BlockHash);
    levelByHash.set(hash, level);
    return hash;
  };

  const block = (level: number, hashes: string[] = []): BlockResponse =>
    ({
      hash: blockHash(level),
      header: { level, predecessor: blockHash(level - 1) },
      operations: [hashes.map((hash) => ({ hash })), [], [], []],
    }) as unknown as BlockResponse;

  const makeContext = (
    heads: BlockResponse[] = [block(201)],
    config: Partial<typeof defaultConfigConfirmation> = {},
    includedAt = 200
  ) => {
    // The subscription emits the given heads and nothing further.
    const subscribeBlock = vi.fn(() => ({
      on: (type: string, cb: (data?: unknown) => void) => {
        if (type === 'data') heads.forEach((h, i) => setTimeout(() => cb(h), i));
      },
      off: () => undefined,
      close: () => undefined,
    }));

    const levelOf = (id: number | string) => {
      if (typeof id === 'number') return id;
      const [hash, back = '0'] = id.split('~');
      const level = levelByHash.get(hash);
      if (level === undefined) throw new Error(`Unknown block ${id}`);
      return level - Number(back);
    };
    const getBlock = vi.fn(async (id: number | string) => {
      const level = levelOf(id);
      return level === includedAt ? block(includedAt, [opHash]) : block(level);
    });

    return {
      config: { ...defaultConfigConfirmation, ...config },
      stream: { subscribeBlock },
      readProvider: { getBlock },
      rpc: { getBlock },
    } as any;
  };

  const levelsFetched = (context: any) =>
    context.readProvider.getBlock.mock.results.map(
      (r: { value: Promise<BlockResponse> }) => r.value
    );

  it('finds an operation included below the first observed head', async () => {
    const context = makeContext();
    const op = new Operation(opHash, {} as ForgedBytes, [], context);

    await expect(op.confirmation(1, 5)).resolves.toBe(200);
    expect(op.includedInBlock).toBe(200);
    const fetched = await Promise.all(levelsFetched(context));
    expect(fetched.map((b) => b.header.level)).toContain(200);
  }, 10000);
});
