import type { EntryBodies, KnownEntry, QueueItem } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import type { Tried } from './trial-ways.ts';

interface OpenCauses {
  readonly learn: (one: KnownEntry) => void;
  // The ids of those for which this one is to be woken, if it leads anybody by then, and who wrote each.
  readonly of: (manager: string) => readonly (readonly [id: string, session: string])[];
}

// Any other report only informs, and may wait. So does one of a Stop.
const isCause = ({ kind, needs, code }: EntryBodies['report']): boolean =>
  (kind !== 'progress' || needs !== 'none') && code !== 'stopped';

// Which reports a message brings. By an "up to and including" also all that are older.
const broughtBy = (entries: readonly KnownEntry[]): ((body: QueueItem) => readonly string[]) => {
  const all = ofKind(entries, 'report');
  const idsOf = Map.groupBy(all, ({ session }) => session);
  const older = new Map(
    [...idsOf.values()].flatMap((its) =>
      its.map(({ body }, at) => [body.id, its.slice(0, at + 1).map((one) => one.body.id)] as const),
    ),
  );
  return ({ reports }) =>
    (reports ?? []).flatMap(({ id, upTo }) => (upTo === true ? (older.get(id) ?? []) : [id]));
};

// The reports so far that wake a manager, and that no message has brought that still counts as given. What
// one Director was given wakes no other.
export const trialOpenCauses = ({ entries, team }: Tried): OpenCauses => {
  const idsIn = broughtBy(entries);
  const written = new Map<string, string>();
  const open = new Map<string, string>();
  // By the ids of the messages, and by those of the reports the messages that brought each.
  const brought = new Map<string, readonly string[]>();
  const by = new Map<string, Set<string>>();
  let director: unknown;
  const learnItem = (body: QueueItem): void => {
    const ids = body.status === 'given' ? idsIn(body) : (brought.get(body.id) ?? []);
    brought.set(body.id, ids);
    for (const id of ids) {
      const items = by.get(id) ?? new Set();
      by.set(id, items);
      if (body.status === 'given') items.add(body.id);
      else items.delete(body.id);
      const session = written.get(id);
      if (items.size > 0) open.delete(id);
      else if (session !== undefined) open.set(id, session);
    }
  };
  return {
    learn: ({ kind, body, session = '' }) => {
      if (kind === 'setting' && body.name === 'director') director = body.value;
      if (kind === 'report' && isCause(body)) {
        written.set(body.id, session);
        open.set(body.id, session);
      }
      if (kind === 'queue') learnItem(body);
    },
    of: (manager) => {
      const leads = [...team.members.keys()];
      const members = manager === director ? leads : (team.members.get(manager) ?? []);
      return [...open].filter(([, session]) => members.includes(session));
    },
  };
};
