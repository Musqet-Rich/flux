import type { Entry } from './entry.ts';
import type { Guard } from './guards.ts';
import { ids } from './ids.ts';
import type { NetworkBodies } from './network-bodies.ts';
import { networkBodies } from './network-bodies.ts';
import type { SessionBodies } from './session-bodies.ts';
import { sessionBodies } from './session-bodies.ts';

// Every kind of entry in 3.0, as the table in 1-log, 2.5 has them, and `choices`.

export type EntryBodies = SessionBodies & NetworkBodies;
export type EntryKind = keyof EntryBodies;

// An entry this box understands. Any other is kept and passed on, and has no effect.
export type KnownEntry = {
  [K in EntryKind]: Omit<Entry, 'kind' | 'body'> & { kind: K; body: EntryBodies[K] };
}[EntryKind];

interface Rule {
  // Names the session it is about.
  session: boolean;
  // Carries the ownership number. A `note` has one even from a box that has lost the session.
  term: boolean;
  // Counts from a limited member too, about itself and the sessions opened on it.
  limited: boolean;
  // What sets two values of this kind apart, besides the session. Not a value if missing, and one
  // entry is none if it gives nothing for it.
  value?: (entry: KnownEntry) => readonly string[] | undefined;
}

const network = { session: false, term: false, limited: false };
const session = { session: true, term: false, limited: false };
const owner = { session: true, term: true, limited: true };

const boxOf = (entry: KnownEntry): string => ids.boxOf(entry.log);
// It is asked about entries that make no sense too, so the field may hold anything.
const field =
  (wanted: string) =>
  ({ body }: KnownEntry): string[] | undefined => {
    const value: unknown = Object.entries(body).find(([name]) => name === wanted)?.[1];
    return typeof value === 'string' || typeof value === 'number' ? [String(value)] : undefined;
  };
const single = (): string[] => [];

const rules: Record<EntryKind, Rule> = {
  setting: { ...network, value: field('name') },
  'box.info': { ...network, limited: true, value: (entry) => [boxOf(entry)] },
  'box.update': { ...network, limited: true, value: (entry) => [boxOf(entry)] },
  'push.key': { ...network, value: single },
  'push.target': { ...network, value: field('app') },
  // Not values. The first one with an id counts, not the newest.
  command: network,
  'command.result': { ...network, limited: true },
  'session.created': { ...session, limited: true, value: single },
  'session.owner': { ...session, term: true, value: single },
  'session.state': { ...owner, value: single },
  queue: { ...owner, value: field('id') },
  'msg.user': owner,
  'msg.agent': owner,
  // So that all of a session are found without its whole chat.
  'msg.file': { ...owner, value: field('id') },
  'turn.ended': owner,
  choices: { ...owner, value: field('turn') },
  note: owner,
  visual: owner,
  'session.mark': { ...session, value: field('name') },
  'session.deleted': { ...session, value: single },
  report: { ...owner, value: field('id') },
  notes: { ...owner, limited: false, value: single },
  account: { ...network, value: field('id') },
  'account.state': {
    ...network,
    limited: true,
    value: (entry) => {
      const account = field('account')(entry);
      return account && [boxOf(entry), ...account];
    },
  },
  'account.using': { ...network, limited: true, value: (entry) => [boxOf(entry)] },
};

const bodies: Record<EntryKind, Guard<unknown>> = { ...networkBodies, ...sessionBodies };

// Whether 3.0 has this kind. If not, the app shows "something newer happened here, update (box)".
const has = (kind: string): kind is EntryKind => Object.hasOwn(rules, kind);

const understands = (entry: Entry): entry is Entry & KnownEntry => {
  if (!has(entry.kind)) return false;
  const rule = rules[entry.kind];
  return (
    rule.session === (entry.session !== undefined) &&
    rule.term === (entry.term !== undefined) &&
    bodies[entry.kind](entry.body)
  );
};

// What an entry is a version of, or nothing if it is not a value or does not say which. Only the
// newest that counts is in force (`stamps.byForce`). It follows from the kind, the session, the body
// and whose log it is in, so an entry cannot claim to be something else. Two keys are equal or not;
// nothing in one is for reading.
const valueKey = (entry: KnownEntry): string | undefined => {
  const parts = rules[entry.kind].value?.(entry);
  return parts && JSON.stringify([entry.kind, entry.session ?? '', ...parts]);
};

// Whether this kind counts from a limited member at all. What else has to hold is in 3-security, 3.5.
const fromLimited = (kind: EntryKind): boolean => rules[kind].limited;

export const entryKinds: {
  all: readonly string[];
  has: typeof has;
  understands: typeof understands;
  valueKey: typeof valueKey;
  fromLimited: typeof fromLimited;
} = { all: Object.keys(rules), has, understands, valueKey, fromLimited };
