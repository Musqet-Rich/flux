import type { SessionRow } from '@flux/protocol';

import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { AskChange } from './ask-change.ts';
import { newKeys } from './new-keys.ts';
import type { PutRows } from './with-put.ts';

export interface Placed {
  row: Pick<SessionRow, 'session'>;
  key: number;
}

export interface RowOrders {
  // Puts one of these rows at `to`, counted without it.
  move: (all: readonly Placed[], session: string, to: number) => void;
  put: Watched<PutRows>;
}

type Change = readonly [session: string, key: number];

const changesOf = (all: readonly Placed[], session: string, to: number): readonly Change[] => {
  const others = all.filter(({ row }) => row.session !== session);
  const keys = newKeys(
    others.map(({ key }) => key),
    to,
  );
  const rows = [session, ...others.slice(to).map(({ row }) => row.session)];
  return rows.slice(0, keys.length).map((one, at) => [one, keys[at] ?? 0]);
};

// Moves rows in the list by hand: one entry for a move, and more only if there is no number left
// between two rows.
export const rowOrders = (
  ask: AskChange,
  stampOf: (session: string) => number | undefined,
): RowOrders => {
  const put = watched<PutRows>(new Map());
  // Unless the row was moved again meanwhile.
  const settle = ([session, key]: Change, stamp: number | undefined): void => {
    if (put.now().get(session)?.key !== key) return;
    const rest = [...put.now()].filter(([one]) => one !== session);
    put.set(new Map(stamp === undefined ? rest : [...rest, [session, { key, stamp }]]));
  };
  // What was written here, by session. Two moves can follow each other faster than the rows.
  const written = new Map<string, number>();

  // The furthest first, so that the rows are in order in between too.
  const write = async (changes: readonly Change[]): Promise<void> => {
    const change = changes.at(-1);
    if (change === undefined) return;
    const [session, value] = change;
    const seen = Math.max(stampOf(session) ?? -1, written.get(session) ?? -1);
    const body = { name: 'order', value };
    const stamp = seen === -1 ? null : seen;
    const now = await ask({ kind: 'session.mark', session, body, stamp });
    if (now === undefined) {
      for (const one of changes) settle(one, undefined);
      return;
    }
    written.set(session, now);
    settle(change, now);
    await write(changes.slice(0, -1));
  };

  let last = Promise.resolve();
  return {
    move: (all, session, to) => {
      const changes = changesOf(all, session, to);
      put.set(new Map([...put.now(), ...changes.map(([one, key]) => [one, { key }] as const)]));
      last = last.then(() => write(changes));
    },
    put,
  };
};
