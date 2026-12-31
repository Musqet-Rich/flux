import type { PullRequest } from '@flux/protocol';

import type { WaitEnd } from './judge-wait.ts';
import { lookWords } from './look-words.ts';
import type { Look } from './pull-request-looks.ts';
import { troubleWords } from './trouble-words.ts';

const again = 'wait again with `flux_pr`';

// What it came to, and what to do next.
const said: Readonly<
  Record<Exclude<WaitEnd, keyof typeof troubleWords>, readonly [string, string]>
> = {
  merged: ['It was merged.', 'Go on with what comes after it.'],
  closed: [
    'It was closed without a merge.',
    'Find out why before you do more on it, and do not open it again unless you are asked to.',
  ],
  changes: [
    'A review asks for changes.',
    `Read it on GitHub, do what it asks or answer it, push, and ${again}.`,
  ],
  moved: [
    'Its last commit on GitHub is not the one that you waited for.',
    `See whether your push arrived or somebody else pushed, and ${again} for the commit that counts.`,
  ],
  conflicts: [
    'GitHub says that it cannot be merged as it is.',
    `Bring its base branch in, settle the conflicts, push, and ${again}. You are not told of these conflicts again before 2 hours are over, also if you wait again before that.`,
  ],
  failed: [
    'Its checks have ended, and not all of them passed.',
    `Read why each of these failed, put it right, push, and ${again}.`,
  ],
  passed: [
    'Its checks have passed: two looks a minute apart saw the same, and nothing that runs.',
    'Go on with what you waited to do.',
  ],
  untested: [
    'No check of it ran, in two looks a minute apart.',
    'Do not wait for its checks again unless you expect some, and say that nothing tested it.',
  ],
  unreadable: [
    'Flux cannot read its checks, as the sign-in of `gh` on this box may not.',
    'Say so at the end of your turn, as the operator has to change that.',
  ],
  over: [
    'You have waited for 2 hours, and nothing that you waited for has come.',
    `See whether something hangs. Then ${again}, or say at the end of your turn what it needs.`,
  ],
};

const isTrouble = (end: WaitEnd): end is keyof typeof troubleWords => end in troubleWords;

const wordsOf = (end: WaitEnd): readonly [string, string] =>
  isTrouble(end)
    ? [
        `Flux cannot look at it any more: ${troubleWords[end]}. So you are told nothing more of it.`,
        `Say so at the end of your turn, and ${again} once that is put right.`,
      ]
    : said[end];

// About the check that was named.
const checkText = (one: PullRequest, look: Look | undefined): string[] => {
  const check = one.wait?.check ?? undefined;
  const { tests = [] } = look?.details ?? {};
  if (check === undefined || tests.length === 0) return [];
  const name = check.trim().toLowerCase();
  const it = tests.find((test) => test.name.trim().toLowerCase() === name);
  if (it?.how === 'skipped') return [`The check ${lookWords.nameIn(check)} was skipped.`];
  return it ? [] : [`No check ${lookWords.nameIn(check)} is among them.`];
};

// What a session is told once its wait is over. It is one paragraph, whatever GitHub says. `before`: the
// pull request with the wait, and `now` as it was last seen.
export const waitWords = (
  end: WaitEnd,
  before: PullRequest,
  now: PullRequest,
  look?: Look,
): string => {
  const [came, next] = wordsOf(end);
  const isLast = isTrouble(end) ? 'When it was last seen:' : undefined;
  return [
    `This is from Flux, about the pull request ${now.id} that you waited for.`,
    came,
    ...(isLast === undefined ? [] : [isLast]),
    lookWords.stands(now, look?.details),
    ...checkText(before, look),
    next,
  ].join(' ');
};
