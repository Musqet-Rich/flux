import type { Entry } from '@flux/protocol';
import { entryKinds, ids } from '@flux/protocol';

import { commandBox } from './command-box.ts';
import type { LogFile } from './log-file.ts';
import type { Owners } from './owners.ts';

// What an entry is and may do, as far as can be said from what is there now.
export interface Judged {
  // As the columns of `d_facts` of these names.
  session: string | null;
  understood: boolean;
  onlyOwner: boolean;
  counts: boolean;
  raises: boolean;
  chat: boolean;
  message: boolean;
  command: string | null;
  waits: 0 | 1 | 2;
}

export interface Court {
  file: LogFile;
  // The id of this box.
  box: string;
  isFull: (box: string) => boolean;
  owned: Owners;
}

// Whether a limited member may write this at all (3-security, 3.5).
const isAllowed = (file: LogFile, one: Entry, writer: string): boolean => {
  if (!entryKinds.has(one.kind) || !entryKinds.fromLimited(one.kind)) return false;
  if (one.session !== undefined) return ids.boxOf(one.session) === writer;
  if (!entryKinds.understands(one) || one.kind !== 'command.result') return true;
  return commandBox(file, one.body.id) === writer;
};

// An order that is only to be known is in no count of what waits (6-director, 3.2).
const waits = (one: Entry): Judged['waits'] => {
  if (!entryKinds.understands(one) || one.kind !== 'queue') return 0;
  const { status, onlyToKnow } = one.body;
  if (status !== 'waiting' && status !== 'held') return 0;
  return onlyToKnow === true ? 2 : 1;
};

export const judge = (
  { file, box, isFull, owned }: Court,
  one: Entry,
  isValue: boolean,
): Judged => {
  const { log, seq, stamp, session, kind, term = 0 } = one;
  const writer = ids.boxOf(log);
  const full = isFull(writer);
  const understood = entryKinds.understands(one);
  const allowed = full || isAllowed(file, one, writer);
  // `understands` sees to it that the kinds which need a term have one. A `note` may also come
  // from a box that has lost the session.
  const onlyOwner =
    allowed &&
    entryKinds.has(kind) &&
    session !== undefined &&
    term > 0 &&
    kind !== 'session.owner' &&
    kind !== 'note';
  const counts = allowed && (!onlyOwner || seq <= owned.countsUpTo(session, term, log, stamp));
  return {
    session: session !== undefined && (full || ids.boxOf(session) === writer) ? session : null,
    understood,
    onlyOwner,
    counts,
    // Its own always do. One that does not count today may count tomorrow, and two versions in
    // one log must not have the same stamp.
    raises: writer === box || (full && counts),
    chat: entryKinds.has(kind) ? understood && (!isValue || kind === 'session.owner') : true,
    message: understood && (kind === 'msg.user' || kind === 'msg.agent'),
    command: !full && understood && one.kind === 'command.result' ? one.body.id : null,
    waits: waits(one),
  };
};
