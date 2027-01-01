import type { TestContext } from 'node:test';

import { runUntil } from './run-until.ts';

export interface RelayOfV2 {
  readonly address: string;
  readonly pid: number;
}

// The relay of V2, on a free port of this machine.
export const relayOfV2 = async (
  t: TestContext,
  {
    base,
    pages,
    file,
  }: {
    readonly base: Readonly<Record<string, string>>;
    readonly pages: string;
    readonly file: string;
  },
): Promise<RelayOfV2> => {
  const { found, pid } = await runUntil(
    t,
    { ...base, FLUX_RELAY_PORT: '0', FLUX_PWA_DIR: pages },
    [file],
    /listening on 127\.0\.0\.1:(\d+)$/u,
  );
  return { address: `http://127.0.0.1:${found}`, pid };
};
