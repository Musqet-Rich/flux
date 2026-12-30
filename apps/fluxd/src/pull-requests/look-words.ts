import type { PullRequest } from '@flux/protocol';

import { cutText } from '../cut-text.ts';
import { quotedName } from '../session/quoted-name.ts';
import type { SeenDetails } from './pull-request-answer.ts';
import type { SeenTest } from './seen-tests.ts';

// The names of checks are somebody else's words: each stands in quotes, on the line that it is in.
const longest = 100;
const most = 20;

const nameIn = (name: string): string =>
  quotedName(name.length > longest ? `${cutText(name, longest)}…` : name);

const namesOf = (tests: readonly SeenTest[]): string => {
  const names = [...new Set(tests.map(({ name }) => nameIn(name)))];
  const more = names.length - most;
  return [...names.slice(0, most), ...(more > 0 ? [`${String(more)} more`] : [])].join(', ');
};

const commit = (head: string): string =>
  /^[\da-f]+$/iu.test(head) ? head.slice(0, 7) : nameIn(head);

const checksText = {
  running: 'Checks are running.',
  passed: 'Its checks passed.',
  failed: 'Its checks failed.',
  unknown: 'Its checks cannot be read.',
};
const reviewText = {
  required: 'It needs a review.',
  approved: 'It is approved.',
  changes: 'A review asks for changes.',
};

// `named`: with the names of those.
const groups = [
  { how: 'passed', as: 'passed', named: false },
  { how: 'failed', as: 'failed', named: true },
  { how: 'running', as: 'still running', named: true },
  { how: 'skipped', as: 'skipped', named: false },
] as const;

const testsText = (
  checks: PullRequest['checks'],
  details: Pick<SeenDetails, 'tests' | 'hasMore'> | undefined,
): string => {
  const { tests = [], hasMore = false } = details ?? {};
  if (tests.length === 0) return checks ? checksText[checks] : 'Nothing tests it.';
  const parts = groups.flatMap(({ how, as, named }) => {
    const some = tests.filter((one) => one.how === how);
    if (some.length === 0) return [];
    return `${String(some.length)} ${as}${named ? ` (${namesOf(some)})` : ''}`;
  });
  const count = String(tests.length);
  if (hasMore) return `Of its first ${count} checks: ${parts.join(', ')}. It has more.`;
  return `${tests.length === 1 ? '1 check' : `${count} checks`}: ${parts.join(', ')}.`;
};

// How a pull request stood when it was looked at, in one line.
const stands = (
  one: Pick<PullRequest, 'head' | 'checks' | 'review'>,
  details?: SeenDetails,
): string =>
  [
    ...(typeof one.head === 'string' && one.head !== ''
      ? [`Its last commit is ${commit(one.head)}.`]
      : []),
    testsText(one.checks, details),
    ...(one.review ? [reviewText[one.review]] : []),
    ...(details?.hasConflicts === true ? ['It has conflicts with its base branch.'] : []),
  ].join(' ');

export const lookWords = { stands, commit, nameIn };
