import type { Github, NoAnswer } from '../src/pull-requests/open-github.ts';
import type { GithubAnswer, Seen, SeenDetails } from '../src/pull-requests/pull-request-answer.ts';
import type { SeenTest } from '../src/pull-requests/seen-tests.ts';

export interface HandGithub extends Github {
  // The ids of each question so far.
  readonly asked: (readonly string[])[];
  // What it says from now on: about each that is named here, or why it says nothing at all.
  answers: Partial<GithubAnswer> | NoAnswer;
  isClosed: boolean;
}

export const seenAs = (more: Partial<Seen> = {}): Seen => ({
  state: 'open',
  head: 'abc',
  title: 'Fix the clock',
  checks: null,
  review: null,
  ...more,
});

// Its checks by their names, and how each of them stands.
export const detailsAs = (
  checks: Readonly<Record<string, SeenTest['how']>> = {},
  more: Partial<SeenDetails> = {},
): SeenDetails => ({
  tests: Object.entries(checks).map(([name, how]) => ({ name, how })),
  hasMore: false,
  hasConflicts: false,
  ...more,
});

// What it says of this one alone.
export const saysOf = (
  id: string,
  seen: Partial<Seen>,
  details: SeenDetails = detailsAs(),
): Partial<GithubAnswer> => ({
  seen: new Map([[id, seenAs(seen)]]),
  details: new Map([[id, details]]),
});

// A GitHub whose answers a test sets by hand.
export const handGithub = (): HandGithub => {
  const hub: HandGithub = {
    asked: [],
    answers: {},
    isClosed: false,
    ask: (ids) => {
      hub.asked.push(ids);
      const { answers } = hub;
      return Promise.resolve(
        typeof answers === 'string'
          ? answers
          : { seen: new Map(), details: new Map(), refused: new Set(), ...answers },
      );
    },
    close: () => {
      hub.isClosed = true;
    },
  };
  return hub;
};
