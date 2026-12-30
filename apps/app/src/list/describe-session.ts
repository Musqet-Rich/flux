import type { Repo, SessionRow } from '@flux/protocol';

import { shortReasons } from '../chat/short-reasons.ts';
import type { Standing } from './standing.ts';
import { whenText } from './when-text.ts';

// By code. A map, as a box may send any text and an object answers to `constructor`.
const named = (all: Record<string, string>): ReadonlyMap<string, string> =>
  new Map(Object.entries(all));

const doings = named({
  compact: 'Making room in its context',
  stop: 'Stopping',
  worktree: 'Making its worktree',
  move: 'Moving to another box',
  take: 'Being taken over',
});

const ends = named({ stopped: 'Stopped', cut: 'Cut off' });

const lastPart = (path: string): string | undefined =>
  path.split(/[/\\]/u).findLast((part) => part !== '');

const repoName = (repo: Repo | null | undefined): string | undefined => {
  if (repo === null || repo === undefined) return undefined;
  return lastPart(typeof repo.remote === 'string' ? repo.remote : (repo.folder ?? ''));
};

// Those that would name the wrong one.
const forManager = new Map([
  ['question', 'Has a question for its manager'],
  ['held', 'Messages wait for its manager'],
]);

interface Words {
  now: number;
  // It waits for its manager and not for the operator.
  isForManager: boolean;
}

const mainWords = (
  { state, place, asks }: SessionRow,
  standing: Standing,
  { now, isForManager }: Words,
): string => {
  const doing = doings.get(state?.doing ?? '');
  // A code from a later version is not one we have words for.
  const words = isForManager ? forManager : shortReasons;
  const reason = words.get(state?.why ?? '') ?? shortReasons.get(state?.why ?? '');
  const question = state?.why === 'question' ? asks?.trim() : '';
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
      return (
        doing ??
        (question === '' ? undefined : question) ??
        reason ??
        (isForManager ? 'Needs its manager' : 'Needs you')
      );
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
  isForManager = false,
): { line: string; standing: string; repo: string | undefined } => {
  const waiting = row.queued === 1 ? '1 message waits' : `${String(row.queued)} messages wait`;
  const main = mainWords(row, standing, { now, isForManager });
  return {
    line: row.queued === 0 ? main : `${main}. ${waiting}`,
    standing: standing === 'finished' ? main : names[standing],
    repo: repoName(row.state?.repo ?? row.repo),
  };
};
