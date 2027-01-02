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

// What a turn ended with that is in Needs you as somebody has to answer it. A report that asks nothing is
// not called a question, and no question of the last reply stands in its place. Only where the agent wrote
// none, and Flux did with `stopped`, that question is what counts (4-session-life, 2.2).
const askedWords = (
  { state, asks, reportKind, reportStatus }: SessionRow,
  reason: string | undefined,
): string | undefined => {
  if (state?.why !== 'question') return reason;
  const [question, status] = [asks?.trim(), reportStatus?.trim()].map((one) =>
    one === '' ? undefined : one,
  );
  if (reportKind === 'done' || reportKind === 'progress' || reportKind === 'blocked') return status;
  return question ?? status ?? reason;
};

interface Words {
  now: number;
  // Why its account cannot be used, if its box has said it.
  account: string | undefined;
  // It waits for its manager and not for the operator.
  isForManager: boolean;
}

const needs = (isForManager: boolean): string => (isForManager ? 'Needs its manager' : 'Needs you');

const mainWords = (
  row: SessionRow,
  standing: Standing,
  { now, isForManager, account }: Words,
): string => {
  const { state, place } = row;
  const doing = doings.get(state?.doing ?? '');
  // A code from a later version is not one we have words for.
  const words = isForManager ? forManager : shortReasons;
  const reason = words.get(state?.why ?? '') ?? shortReasons.get(state?.why ?? '');
  switch (standing) {
    case 'starting':
      return state ? 'Starting' : 'Waiting for its box';
    case 'moving':
      return doing ?? 'Moving';
    case 'working':
      return doing ?? 'Working';
    case 'waiting':
      return (
        (state?.why === 'no_account' ? account : undefined) ?? reason ?? 'Waiting for an account'
      );
    case 'snoozed':
      return `Back ${whenText(place?.until ?? now, now)}, or sooner if it needs you`;
    case 'settled':
      return 'Settled';
    case 'needs_you':
      return doing ?? askedWords(row, reason) ?? needs(isForManager);
    case 'finished':
      return doing ?? ends.get(state?.turn?.how ?? '') ?? 'Finished';
    default:
      return standing satisfies never;
  }
};

const names: Readonly<Record<Exclude<Standing, 'finished' | 'needs_you'>, string>> = {
  starting: 'Starting',
  working: 'Working',
  waiting: 'Waiting for account',
  moving: 'Moving',
  snoozed: 'Snoozed',
  settled: 'Settled',
};

const standsAs = (standing: Standing, main: string, isForManager: boolean): string => {
  if (standing === 'finished') return main;
  return standing === 'needs_you' ? needs(isForManager) : names[standing];
};

// A session in a few words: what its row says below the title, and for its own screen the standing
// and the repo. One that is over is called the same in both.
export const describeSession = (
  row: SessionRow,
  standing: Standing,
  now: number,
  isForManager = false,
  account?: string,
): { line: string; standing: string; repo: string | undefined } => {
  const waiting = row.queued === 1 ? '1 message waits' : `${String(row.queued)} messages wait`;
  const main = mainWords(row, standing, { now, isForManager, account });
  return {
    line: row.queued === 0 ? main : `${main}. ${waiting}`,
    standing: standsAs(standing, main, isForManager),
    repo: repoName(row.state?.repo ?? row.repo),
  };
};
