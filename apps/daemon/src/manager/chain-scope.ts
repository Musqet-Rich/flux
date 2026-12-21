import type { SessionSummary } from '@flux/protocol';

import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import { treeIndex } from '../tree/tree-index.ts';

// A `chain` manager's reach (ADR 0042 § 2), checked against the persisted tree on every verb. A
// general lists, reads, sends to, archives and answers only its descendants. The field marshal (no
// parent) keeps the fleet-wide list and read; its send, archive and answer cover its subtree and the
// parentless sessions. A plain 0025 manager is not narrowed. Only the chain gate makes a session
// `chain`, so with it off every check here passes and nothing changes.

type ScopedVerb = 'read' | 'send' | 'archive' | 'answer';

// The targeted requests and the verb each is; `events.read` with a target is a read.
const verbOf = {
  'session.send': 'send',
  // Only an archiving update is scoped here: a rename has its own, narrower rule.
  'session.update': 'archive',
  'session.read': 'read',
  'session.answer': 'answer',
  'events.read': 'read',
} as const satisfies Record<string, ScopedVerb>;

export type ScopedRequest = keyof typeof verbOf;

const isMarshal = (caller: SessionRecord): boolean => caller.parent === undefined;

const reaches = (
  sessions: SessionStore,
  caller: SessionRecord,
  target: SessionRecord,
  verb: ScopedVerb,
): boolean => {
  if (caller.chain !== true) return true;
  if (treeIndex(sessions).isDescendant(target.session, caller.session)) return true;
  return isMarshal(caller) && (verb === 'read' || target.parent === undefined);
};

const refuseOutside = (
  sessions: SessionStore,
  caller: SessionRecord,
  target: SessionRecord,
  request: ScopedRequest,
): void => {
  const verb = verbOf[request];
  if (reaches(sessions, caller, target, verb)) return;
  const reach = isMarshal(caller) ? 'your subtree and parentless sessions' : 'your subtree';
  throw new DaemonError(
    'bad_params',
    `session ${target.session} is outside your reach: you may ${verb} only ${reach}`,
  );
};

// Whether a `chain` caller may answer the target's asks: its reach replaces the plain manager's
// "only the sessions it opened".
const answers = (sessions: SessionStore, caller: SessionRecord, target: SessionRecord): boolean =>
  caller.chain === true && reaches(sessions, caller, target, 'answer');

// Whether a `chain` manager's send reach still covers the session: the router's test for a
// sender (ADR 0042 § 5, routing/route-plan.ts).
const covers = (sessions: SessionStore, manager: string, session: string): boolean =>
  reaches(sessions, sessions.get(manager), sessions.get(session), 'send');

// A general's descendants, the most it may read; undefined for anyone else, who reads everything.
const subtree = (all: SessionSummary[], caller: SessionRecord): SessionSummary[] | undefined => {
  if (caller.chain !== true || isMarshal(caller)) return undefined;
  const tree = treeIndex({ list: () => all });
  return all.filter((s) => tree.isDescendant(s.session, caller.session));
};

// The sessions the caller's list shows: a general's descendants, else all of them.
const listed = (sessions: SessionStore, caller: SessionRecord): SessionSummary[] => {
  const all = sessions.list();
  return subtree(all, caller) ?? all;
};

// The session ids an untargeted read is narrowed to: a general itself and its descendants, else
// undefined. Its own events are its own to read, as a plain manager's are.
const readable = (sessions: SessionStore, caller: SessionRecord): string[] | undefined => {
  const below = subtree(sessions.list(), caller);
  return below === undefined ? undefined : [caller.session, ...below.map((s) => s.session)];
};

export const chainScope: {
  refuse: typeof refuseOutside;
  answers: typeof answers;
  covers: typeof covers;
  listed: typeof listed;
  readable: typeof readable;
} = { refuse: refuseOutside, answers, covers, listed, readable };
