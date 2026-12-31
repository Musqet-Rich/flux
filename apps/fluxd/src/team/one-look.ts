import type { EntryKind, KnownEntry } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

const isOf =
  <K extends EntryKind>(kind: K) =>
  (one: KnownEntry): one is Extract<KnownEntry, { kind: K }> =>
    one.kind === kind;

// The log for one look at it, in which nothing is written: what is in force of all sessions is read once,
// however many ask. Whose team is whose comes from every session that ever was, and one look asks for that
// several times.
export const oneLook = (log: LogStore): LogStore => {
  const seen = new Map<EntryKind, readonly KnownEntry[]>();
  return {
    ...log,
    values: (kind, session) => {
      if (session !== undefined) return log.values(kind, session);
      const all = seen.get(kind) ?? log.values(kind);
      seen.set(kind, all);
      return all.filter(isOf(kind));
    },
  };
};
