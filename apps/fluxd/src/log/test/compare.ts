import type { Entry, KnownEntry } from '@flux/protocol';
import { entry, entryKinds, ids } from '@flux/protocol';

import type { LogStore } from '../log-store.ts';
import { logs } from './logs.ts';
import type { Machine } from './machine.ts';

// What boxes hold and make of it, in a form that can be compared.

const tables = [
  'd_facts',
  'd_in_force',
  'd_owners',
  'd_commands',
  'd_about',
  'd_reports',
  'd_writers',
];

// Everything that is worked out, but for `raises`: a box's own entries always do that.
const workedOut = ({ folder }: Machine, leftOut: ReadonlySet<string> = new Set()): unknown =>
  tables.map((name) =>
    logs
      .table(folder(), name)
      .filter(({ log, seq }) => !leftOut.has(`${String(log)} ${String(seq)}`))
      .map(({ raises: _own, ...row }) => row),
  );

const allAfter = (store: LogStore, log: string): string[] => {
  const texts: string[] = [];
  for (let page = store.after(log, 0); page.length > 0; page = store.after(log, texts.length)) {
    texts.push(...page);
  }
  return texts;
};

// By log and number.
const entries = ({ store }: Machine): Record<string, string> =>
  Object.fromEntries(
    Object.keys(store.held()).flatMap((log) =>
      allAfter(store, log).map((text, at) => [`${log} ${at + 1}`, text]),
    ),
  );

// The usage, and that it is deleted (1-log, 3.7).
const stays = new Set(['turn.ended', 'session.deleted']);

const isDeleted = ({ store }: Machine, session = ''): boolean =>
  store.values('session.deleted', session).some(({ body }) => body.deleted);

const sentTo = (one: Entry): string | undefined =>
  entryKinds.understands(one) && one.kind === 'command' && ids.isSession(one.body.to)
    ? one.body.to
    : undefined;

// Places that are neither as they were written nor rightly a hole, and those of a deleted session
// that still have words. A command and its result may be a hole: they go with their session.
const wrong = (one: Machine, written: ReadonlyMap<string, string>): string[] =>
  Object.entries(entries(one)).flatMap(([place, text]) => {
    const [before, now] = [entry.read(written.get(place)), entry.read(text)];
    if (!before.ok || !now.ok) return [place];
    if (before.value.type === 'hole') return text === written.get(place) ? [] : [place];
    const { kind, session = sentTo(before.value) } = before.value;
    const isGone = isDeleted(one, session) && !stays.has(kind);
    if (now.value.type === 'hole') return isGone || kind.startsWith('command') ? [] : [place];
    return text === written.get(place) && !isGone ? [] : [place];
  });

const known = (one: Machine): [place: string, entry: KnownEntry][] =>
  Object.entries(entries(one)).flatMap(([place, text]): [string, KnownEntry][] => {
    const reading = entry.read(text);
    if (!reading.ok || reading.value.type === 'hole') return [];
    return entryKinds.understands(reading.value) ? [[place, reading.value]] : [];
  });

// The result that names the session a command opened. It stays on every box (1-log, 3.7).
const isOpening = (answer: unknown): boolean =>
  typeof answer === 'object' && answer !== null && 'session' in answer;

// The places of all other results whose command is gone. One that came when its command was erased
// already stays, and is erased where it came before that. So boxes may differ in these for good.
const lateResults = (members: readonly Machine[]): Set<string> =>
  new Set(
    members.flatMap((one) => {
      const all = known(one);
      const asked = new Set(
        all.flatMap(([, { kind, body }]) => (kind === 'command' ? [body.id] : [])),
      );
      return all.flatMap(([place, { kind, body }]) =>
        kind === 'command.result' && !asked.has(body.id) && !isOpening(body.answer) ? [place] : [],
      );
    }),
  );

// The ids of the commands that have no end in the entries, and of those that the box says are open.
const openCommands = (one: Machine): { byHand: string[]; said: string[] } => {
  const all = known(one).map(([, value]) => value);
  const ended = new Set(
    all.flatMap(({ kind, body }) =>
      kind === 'command.result' && body.state !== 'started' ? [body.id] : [],
    ),
  );
  const asked = all.flatMap(({ kind, body }) => (kind === 'command' ? [body.id] : []));
  return {
    byHand: asked.filter((id) => !ended.has(id)).toSorted(),
    said: one.store
      .openCommands()
      .map(({ body }) => body.id)
      .toSorted(),
  };
};

const areCaughtUp = (members: readonly Machine[]): boolean =>
  members.every((one) =>
    members.every((other) => one === other || one.copier.isCaughtUp(other.id)),
  );

export const compare = { workedOut, entries, wrong, lateResults, openCommands, areCaughtUp };
