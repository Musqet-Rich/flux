import type { Repo, SessionRow } from '@flux/protocol';

import type { Standing } from './standing.ts';
import { whenText } from './when-text.ts';

// By code. A map, as a box may send any text and an object answers to `constructor`.
const words = (all: Record<string, string>): ReadonlyMap<string, string> =>
  new Map(Object.entries(all));

const reasons = words({
  question: 'Has a question for you',
  failed: 'Its last turn failed',
  cut: 'Its work was cut off',
  worktree_failed: 'Its worktree could not be made',
  held: 'Messages wait for you to send them',
  away: 'Its work was cut off while its box was away',
  context_full: 'Its context is full',
  sign_in: 'Found another sign-in and needs your answer',
  other_account: 'Its box is signed in to another account',
  no_answer: 'Claude Code does not say which account it uses',
  service: 'The service cannot be reached',
  no_account: 'No account can be used now',
  no_agent: 'Its box has nothing that can run its agent',
  unusable_agent: 'Claude Code on its box cannot be used',
});

const doings = words({
  compact: 'Making room in its context',
  stop: 'Stopping',
  worktree: 'Making its worktree',
  move: 'Moving to another box',
  take: 'Being taken over',
});

const ends = words({ stopped: 'Stopped', cut: 'Cut off' });

const lastPart = (path: string): string | undefined =>
  path.split(/[/\\]/u).findLast((part) => part !== '');

const repoName = (repo: Repo | null | undefined): string | undefined => {
  if (repo === null || repo === undefined) return undefined;
  return lastPart(typeof repo.remote === 'string' ? repo.remote : (repo.folder ?? ''));
};

const mainWords = ({ state, place }: SessionRow, standing: Standing, now: number): string => {
  const doing = doings.get(state?.doing ?? '');
  // A code from a later version is not one we have words for.
  const reason = reasons.get(state?.why ?? '');
  switch (standing) {
    case 'starting':
      return 'Waiting for its box';
    case 'moving':
      return doing ?? 'Moving';
    case 'working':
      return doing ?? 'Working';
    case 'waiting':
      return reason ?? 'Waiting for an account';
    case 'snoozed':
      return `Back ${whenText(place?.until ?? now, now)}, or sooner if it needs you`;
    case 'settled':
      return 'Settled';
    case 'needs_you':
      return doing ?? reason ?? 'Needs you';
    case 'finished':
      return doing ?? ends.get(state?.turn?.how ?? '') ?? 'Finished';
    default:
      return standing satisfies never;
  }
};

const names: Readonly<Record<Exclude<Standing, 'finished'>, string>> = {
  starting: 'Starting',
  working: 'Working',
  waiting: 'Waiting for account',
  moving: 'Moving',
  snoozed: 'Snoozed',
  settled: 'Settled',
  needs_you: 'Needs you',
};

// A session in a few words: what its row says below the title, and for its own screen the standing
// and the repo. One that is over is called the same in both.
export const describeSession = (
  row: SessionRow,
  standing: Standing,
  now: number,
): { line: string; standing: string; repo: string | undefined } => {
  const waiting = row.queued === 1 ? '1 message waits' : `${String(row.queued)} messages wait`;
  const main = mainWords(row, standing, now);
  return {
    line: row.queued === 0 ? main : `${main}. ${waiting}`,
    standing: standing === 'finished' ? main : names[standing],
    repo: repoName(row.state?.repo ?? row.repo),
  };
};
