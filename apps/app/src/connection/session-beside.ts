import type { CommandName, Entry, Hole, KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

// Reports that came live and that no wake has named yet. The box gives those of a wake right before it,
// so this is far more than it takes.
const mostWaiting = 500;

const names: ReadonlySet<string> = new Set<CommandName>([
  'session.stop',
  'session.continue',
  'queue.now',
]);

const nameOf = ({ log, seq }: Pick<Entry, 'log' | 'seq'>): string => `${log} ${String(seq)}`;

const known = (entries: readonly (Entry | Hole)[]): KnownEntry[] =>
  entries.flatMap((one) => (one.type === 'entry' && entryKinds.understands(one) ? [one] : []));

// What the chat of a session needs and is none of its entries (1-log, 3.3): the reports that its wakes
// name, who stopped it or had it go on, and what the queue said of a message on the page before.
export interface SessionBeside {
  // The same list until something changes, in no order.
  list: () => readonly KnownEntry[];
  // What came with a page. All of it counts.
  page: (entries: readonly (Entry | Hole)[]) => void;
  // Entries of every session, as they arrive.
  live: (entries: readonly (Entry | Hole)[]) => void;
}

export const sessionBeside = (session: string): SessionBeside => {
  const held = new Map<string, KnownEntry>();
  const asked = new Set<string>();
  const waiting = new Map<string, KnownEntry>();
  let list: readonly KnownEntry[] = [];

  const add = (entries: readonly KnownEntry[]): void => {
    const fresh = entries.filter((one) => !held.has(nameOf(one)));
    if (fresh.length === 0) return;
    for (const one of fresh) {
      held.set(nameOf(one), one);
      if (one.kind === 'command') asked.add(one.body.id);
    }
    list = [...held.values()];
  };

  // A report by its id: a later version of it takes its place.
  const wait = (report: KnownEntry, id: string): void => {
    waiting.delete(id);
    waiting.set(id, report);
    const [oldest] = waiting.keys();
    if (waiting.size > mostWaiting && oldest !== undefined) waiting.delete(oldest);
  };

  const came = (one: KnownEntry): void => {
    if (one.kind === 'report' && one.session !== session) wait(one, one.body.id);
    if (one.kind === 'command' && one.body.to === session && names.has(one.body.name)) add([one]);
    if (one.kind === 'command.result' && asked.has(one.body.id)) add([one]);
    if (one.kind === 'queue' && one.session === session) {
      add((one.body.reports ?? []).flatMap(({ id }) => waiting.get(id) ?? []));
    }
  };

  const drop = (entries: readonly (Entry | Hole)[]): void => {
    const gone = entries.filter((one) => one.type === 'hole' && held.delete(nameOf(one)));
    if (gone.length > 0) list = [...held.values()];
  };

  return {
    list: () => list,
    page: (entries) => {
      add(known(entries));
    },
    live: (entries) => {
      drop(entries);
      for (const one of known(entries)) came(one);
    },
  };
};
