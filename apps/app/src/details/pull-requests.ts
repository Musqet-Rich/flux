import type { PullRequest, PullRequestTrouble } from '@flux/protocol';

import { timeAgo } from '../list/time-ago.ts';

export interface ShownPullRequest {
  id: string;
  // Its number, with the repo if there are several of them.
  name: string;
  // Missing if it is not on a site we know the addresses of. Then it is only text.
  href: string | undefined;
  // Somebody else's words.
  title: string | undefined;
  about: string;
  isBad: boolean;
  // How old that is, if it may be out of date.
  age: string | undefined;
}

// What tells how old the last look is.
export interface LookedFrom {
  now: number;
  // Missing while it is not known.
  isAwake: boolean | undefined;
  // The last contact with its box, if it is known.
  last: number | undefined;
  // When the session was settled by hand, if it is. Its box stops looking then.
  settled: number | undefined;
}

const form = /^github\.com\/([\w.-]+\/[\w.-]+)#([1-9]\d*)$/u;
// `.` and `..` would lead somewhere else.
const dots = /(?:^|\/)\.{1,2}(?:\/|$)/u;

const addressOf = (id: string): string | undefined => {
  const [, repo, number] = form.exec(id) ?? [];
  if (repo === undefined || number === undefined || dots.test(repo)) return undefined;
  return `https://github.com/${repo}/pull/${number}`;
};

const checksText = {
  running: 'Checks are running.',
  passed: 'Checks passed.',
  failed: 'Checks failed.',
  unknown: 'Its checks cannot be read.',
} as const;
const reviewText = {
  required: 'Needs a review.',
  approved: 'Approved.',
  changes: 'Changes were asked for.',
} as const;
const troubleText: Readonly<Record<PullRequestTrouble, string>> = {
  no_program: 'its box does not have gh, which Flux asks GitHub with',
  signed_out: 'gh is not signed in on its box',
  refused: 'GitHub does not show it to the sign-in on its box, or it is gone',
  no_answer: 'GitHub gives no answer',
};

// Before its box has looked for the first time it has neither.
const isSeen = ({ title, checks }: PullRequest): boolean =>
  typeof title === 'string' || checks !== undefined;

const aboutText = (one: PullRequest): string => {
  if (one.state === 'merged') return 'Merged.';
  if (one.state === 'closed') return 'Closed without a merge.';
  if (!isSeen(one)) return 'Open.';
  const { checks, review, conflict } = one;
  return [
    'Open.',
    ...(conflict ? ['It has conflicts with its base branch.'] : []),
    typeof checks === 'string' ? checksText[checks] : 'Nothing checks it.',
    ...(typeof review === 'string' ? [reviewText[review]] : []),
  ].join(' ');
};

const agoText = (moment: number, now: number): string => {
  const ago = timeAgo(moment, now);
  return ago === 'now' ? 'a moment ago' : `${ago} ago`;
};

// Only of one that is open: nothing more comes of the others.
const ageText = (one: PullRequest, from: LookedFrom): string | undefined => {
  const { now, isAwake, last, settled } = from;
  if (one.state !== 'open') return undefined;
  const { trouble, troubleSince } = one;
  if (typeof trouble === 'string') {
    const why = troubleText[trouble];
    if (!isSeen(one)) return `Flux could not look at it yet: ${why}.`;
    return typeof troubleSince === 'number'
      ? `As it was ${agoText(troubleSince, now)}. Since then ${why}.`
      : `This may be out of date: ${why}.`;
  }
  if (settled !== undefined) {
    return `As it was ${agoText(settled, now)}, when the session was settled.`;
  }
  if (isAwake !== false) return undefined;
  return last === undefined
    ? 'This may be out of date: its box is asleep.'
    : `As it was ${agoText(last, now)}. Its box is asleep.`;
};

// Those of a session for people to read: first those that are open, and of each the newest first.
export const pullRequests = (
  all: readonly PullRequest[],
  from: LookedFrom,
): readonly ShownPullRequest[] => {
  const repos = new Set(all.map(({ id }) => id.replace(/#\d+$/u, '')));
  const newest = all.toReversed();
  return [
    ...newest.filter(({ state }) => state === 'open'),
    ...newest.filter(({ state }) => state !== 'open'),
  ].map((one) => ({
    id: one.id,
    name: one.id.slice(repos.size > 1 ? one.id.indexOf('/') + 1 : one.id.lastIndexOf('#')),
    href: addressOf(one.id),
    title: one.title ?? undefined,
    about: aboutText(one),
    isBad: one.state === 'open' && (one.checks === 'failed' || Boolean(one.conflict)),
    age: ageText(one, from),
  }));
};
