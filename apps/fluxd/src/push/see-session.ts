import type { KnownEntry, SessionState } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { team } from '../team/team.ts';
import type { PushFile } from './push-file.ts';
import { whoseItIs } from './whose-it-is.ts';

const minute = 60_000;
// An app that shows the session says by then that it was seen.
const untilSeen = 5000;
// What is older when this box learns of it is no news any more (3-security, 3.8).
const news = 10 * minute;

const alone = ' alone';

// `since` moves only with `run`. A session that needs its person can come to need something else
// without a turn in between, as when a sign-in changed, and that is news too. So is it if nobody is above
// it any more that could answer.
const reasonOf = (log: LogStore, session: string, state: SessionState): string => {
  const { run, since, why } = state;
  // Who is above one that has finished changes nothing, and that costs a look through the log. Most of
  // all that ever were have finished.
  const row = run === 'needs_you' ? team.row(log, session) : undefined;
  const isAlone = row !== undefined && whoseItIs(log, row) === 'nobody';
  return `${String(since)} ${why ?? ''}${isAlone ? alone : ''}`;
};

// Notices what has become of a session, to be judged a moment later.
const see = (
  {
    store,
    file,
    now,
  }: { store: LogStore; file: Pick<PushFile, 'reason' | 'notice'>; now: () => number },
  { session, body, stamp }: Extract<KnownEntry, { kind: 'session.state' }>,
): void => {
  const { run, since } = body;
  if (session === undefined || typeof since !== 'number') return;
  if (run !== 'needs_you' && run !== 'finished') return;
  if (store.values('session.created', session).length === 0) return;
  const [reason, before] = [reasonOf(store, session, body), file.reason(session)];
  if (before === reason) return;
  // Who saw what it needed before has not seen this.
  const changed = before?.startsWith(`${String(since)} `) === true ? stamp : since;
  const from = reason === `${String(before)}${alone}` ? now() : changed;
  const isNews = now() - from <= news;
  file.notice({ session, since: from }, isNews ? now() + untilSeen : null, reason);
};

export const seeSession = { reasonOf, see };
