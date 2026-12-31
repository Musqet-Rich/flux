import type { SessionState } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import { newNotes } from '../notes/new-notes.ts';
import { afterTurn } from './after-turn.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { turnEntries } from './turn-entries.ts';

const cleared =
  'The context was cleared. The agent begins anew here, and no longer knows what is above this line.';
const notTold = 'What it was still to be told of its work before is left out.';

// Why a session needs its person that has to do with what the agent did, or held, before.
const ofItsWork = new Set<unknown>([
  'question',
  'failed',
  'cut',
  'away',
  'context_full',
  'worktree_failed',
]);

// How it stands without that work. With nothing of the person's in the queue nothing is left open.
const stands = (log: SessionLog): Partial<SessionState> => {
  const { why, repo, folder } = log.state() ?? {};
  // It was opened for that worktree, and works nowhere else.
  const needsIt = why === 'worktree_failed' && (repo ?? null) !== null && (folder ?? null) === null;
  if ((why ?? null) === null || needsIt) return {};
  const queue = log.queue().filter((one) => !fluxItem.isOfItsWork(one));
  if (queue.length > 0 && !ofItsWork.has(why)) return {};
  return queue.some(({ status }) => status === 'held')
    ? { run: 'needs_you', why: 'held' }
    : { run: 'finished', why: null, foundSignIns: null };
};

// What is written once the agent of a session is to begin anew in this history (4-session-life, 3.10).
// Its last work goes with what it knew: that it is to carry on, and a worktree that it asked for. What a
// manager noted down goes into the log with that, as its agent goes on with nothing else.
export const clearEntries = (
  parts: Pick<SessionParts, 'log' | 'notes'>,
  log: SessionLog,
  history: { id: string; after: string },
): Draft[] => {
  const ours = log.queue().filter((one) => fluxItem.isOfItsWork(one));
  const text = ours.length === 0 ? cleared : `${cleared} ${notTold}`;
  return [
    ...newNotes(parts, log),
    log.entry('note', { text, history: history.id }),
    ...ours.map((item) => turnEntries.drop(log, item)),
    log.change({
      ...stands(log),
      history,
      context: null,
      contextCompacted: null,
      compactAt: null,
      afterTurn: afterTurn(log.state(), { compact: null, worktree: null }),
    }),
  ];
};
