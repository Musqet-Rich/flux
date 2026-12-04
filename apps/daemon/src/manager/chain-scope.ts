import type { SessionSummary } from '@flux/protocol';

import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import { treeIndex } from '../tree/tree-index.ts';

// A `chain` manager's reach (ADR 0042 § 2), checked against the persisted tree on every verb. A
// general lists, reads, sends to, closes and answers only its descendants. The field marshal (no
// parent) keeps the fleet-wide list and read; its send, close and answer cover its subtree and the
// parentless sessions. A plain 0025 manager is not narrowed. Only the chain gate makes a session
// `chain`, so with it off every check here passes and nothing changes.

export type ScopedVerb = 'read' | 'send' | 'close' | 'answer';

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
  verb: ScopedVerb,
): void => {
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

// The sessions the caller's list shows: a general's descendants, else all of them.
const listed = (sessions: SessionStore, caller: SessionRecord): SessionSummary[] => {
  const all = sessions.list();
  if (caller.chain !== true || isMarshal(caller)) return all;
  const tree = treeIndex({ list: () => all });
  return all.filter((s) => tree.isDescendant(s.session, caller.session));
};

export const chainScope: {
  refuse: typeof refuseOutside;
  answers: typeof answers;
  listed: typeof listed;
} = { refuse: refuseOutside, answers, listed };
