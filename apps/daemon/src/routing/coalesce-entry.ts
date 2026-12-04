import type { InboxEntry, NewEntry } from './inbox-entry.ts';

// § 7's coalescing, pure. For each child a manager's inbox keeps its open asks, its notes, and
// one `queued` state entry: the newest. So a new state entry supersedes the child's queued state
// entry, and a new `context-high` its queued `context-high`; asks and other notes supersede
// nothing and are never superseded. `in_flight` entries are never touched. The survivor stays
// waking if anything it replaced was, keeps § 20's flags if either had them, and carries the
// history and ids of what it replaced.

const notes = new Set(['context-high', 'write.dropped', 'note']);

const isState = (kind: string): boolean => kind !== 'ask' && !notes.has(kind);

const replaces = (incoming: string, older: string): boolean =>
  isState(incoming) ? isState(older) : incoming === 'context-high' && older === 'context-high';

// "done 10:20", on the box's UTC clock.
const label = (kind: string, at: string): string => `${kind} ${at.slice(11, 16)}`;

export interface Coalesced {
  waking: boolean;
  operatorPushed: boolean;
  stuckExempt: boolean;
  history: string;
  supersedes: string[];
  // The ids of the entries it replaces, now `superseded`.
  replaced: string[];
}

export const coalesceEntry = (
  entry: NewEntry,
  at: string,
  open: readonly InboxEntry[],
): Coalesced => {
  const old = open.filter(
    (e) => e.child === entry.child && e.state === 'queued' && replaces(entry.kind, e.kind),
  );
  const chain = old.map((e) => (e.history === '' ? label(e.kind, e.createdAt) : e.history));
  return {
    waking: entry.waking || old.some((e) => e.waking),
    operatorPushed: entry.operatorPushed === true || old.some((e) => e.operatorPushed),
    stuckExempt: entry.stuckExempt === true || old.some((e) => e.stuckExempt),
    history: old.length === 0 ? '' : [...chain, label(entry.kind, at)].join(' → '),
    supersedes: old.flatMap((e) => [...e.supersedes, e.id]),
    replaced: old.map((e) => e.id),
  };
};
