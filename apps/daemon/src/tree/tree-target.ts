import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';

// The checks an operator tree call (ADR 0042 § 1) makes on the sessions it changes. `live`: an
// archived session comes back through unarchive (§ 15), never by being placed. `idle`: a session
// whose `chain` flag changes has its agent closed, as `sessions.restart` does, so its floor,
// scope and routing start together at its next message; one mid-turn or waiting on an ask is
// refused rather than cut off. An `ended` one has no agent to close.

const live = (sessions: SessionStore, session: string): SessionRecord => {
  const record = sessions.get(session);
  if (!record.archived) return record;
  throw new DaemonError('bad_params', `session ${session} is archived: unarchive it first`);
};

const idle = (record: SessionRecord): void => {
  if (record.state === 'idle' || record.state === 'ended') return;
  throw new DaemonError(
    'conflict',
    `session ${record.session} is ${record.state === 'running' ? 'running' : 'waiting on an ask'}: try again once it is idle`,
  );
};

export const treeTarget: { live: typeof live; idle: typeof idle } = { live, idle };
