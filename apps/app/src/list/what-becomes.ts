import type { SessionRow } from '@flux/protocol';

import type { Closing } from './close-one.ts';
import { placeChange } from './place-change.ts';

interface From {
  // By the clock of the box.
  now: number;
  // Whether settling removes a worktree whose pull requests are merged.
  removesMerged: boolean;
  // Its box does all this only when it wakes.
  isAsleep: boolean;
}

const messages = (count: number): string =>
  count === 1 ? '1 message' : `${String(count)} messages`;

const isAre = (count: number): string => (count === 1 ? 'is' : 'are');

const turnText = (how: Closing, row: SessionRow, now: number): string | undefined => {
  if (!placeChange.isAtWork(row, now)) return undefined;
  if (how === 'delete') return 'Its turn is stopped.';
  // One that comes to need somebody after it was settled shows again (4-session-life, 2.3).
  return 'It is at work, and settles when that is done. If it needs somebody then, it stays open.';
};

const questionText = ({ state }: SessionRow): string | undefined =>
  state?.run === 'needs_you' && state.why === 'question'
    ? 'It asks something that has no answer yet.'
    : undefined;

// After a Stop, or where the person is to look first, what waits is held until somebody writes.
const isHeld = ({ state }: SessionRow): boolean =>
  state?.turn?.how === 'stopped' || ['held', 'away', 'cut'].includes(state?.why ?? '');

// A message that is still given to it opens the session again, and then its agent stays.
const isKept = (how: Closing, row: SessionRow): boolean =>
  how === 'settle' && row.queued > 0 && !isHeld(row);

// Settling ends the agent and all this, as deleting does.
const backgroundText = (how: Closing, row: SessionRow): string | undefined => {
  if ((row.state?.background ?? []).length === 0) return undefined;
  return isKept(how, row) ? 'What it left running goes on.' : 'What it left running is stopped.';
};

// Nobody looks at the pull requests of a session that is settled or deleted.
const pullRequestText = (how: Closing, row: SessionRow): string | undefined => {
  const waits = (row.state?.pullRequests ?? []).some((one) => one.waits);
  return waits && !isKept(how, row) ? 'It no longer waits for its pull request.' : undefined;
};

const waitingText = (how: Closing, row: SessionRow): string | undefined => {
  const { queued } = row;
  if (queued === 0) return undefined;
  const all = messages(queued);
  if (how === 'delete') return `${all} that ${queued === 1 ? 'waits is' : 'wait are'} not sent.`;
  // What is held stays so. Anything else opens a turn, and that opens the session again.
  return isHeld(row)
    ? `${all} ${isAre(queued)} held, and ${queued === 1 ? 'stays' : 'stay'} so.`
    : `${all} ${isAre(queued)} still given to it, and it opens again for ${queued === 1 ? 'that' : 'those'}.`;
};

const worktreeText = (
  how: Closing,
  { state }: SessionRow,
  removesMerged: boolean,
): string | undefined => {
  // Without a repo it works in a folder of the person's own.
  if (!state?.repo || typeof state.folder !== 'string') return undefined;
  if (how === 'delete') return 'Its worktree goes after 7 days, unless work in it would be lost.';
  const all = state.pullRequests ?? [];
  const isMerged = all.length > 0 && all.every((one) => one.state === 'merged');
  return isMerged && removesMerged
    ? 'Its worktree goes, unless work in it would be lost.'
    : 'Its worktree stays.';
};

// What settling or deleting does to one session, by the rules that hold for any (4-session-life, 2.3).
export const whatBecomes = (
  how: Closing,
  row: SessionRow,
  { now, removesMerged, isAsleep }: From,
): string => {
  const all = [
    turnText(how, row, now),
    questionText(row),
    backgroundText(how, row),
    pullRequestText(how, row),
    waitingText(how, row),
    worktreeText(how, row, removesMerged),
  ].filter((one) => one !== undefined);
  const nothing = how === 'delete' ? 'Its agent is stopped.' : 'Nothing is under way in it.';
  const text = all.length > 0 ? all.join(' ') : nothing;
  return isAsleep ? `${text} Its box is asleep, and does its part when it wakes.` : text;
};
