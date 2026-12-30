import type { SessionRow } from '@flux/protocol';

interface Put {
  key: number;
  // Once a box has written it. The row that says so may still be on its way.
  stamp?: number;
}

export type PutRows = ReadonlyMap<string, Put>;

// A row stays where it was let go while a box is asked, and goes back if that says no.
export const withPut = (sessions: readonly SessionRow[], put: PutRows): readonly SessionRow[] =>
  sessions.map((row) => {
    const { key, stamp = Infinity } = put.get(row.session) ?? {};
    if (key === undefined || (row.stamps?.order ?? -1) >= stamp) return row;
    return { ...row, order: key, stamps: { ...row.stamps, order: stamp } };
  });
