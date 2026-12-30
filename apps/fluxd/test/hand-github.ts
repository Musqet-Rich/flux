import type { Github, NoAnswer } from '../src/pull-requests/open-github.ts';
import type { GithubAnswer, Seen } from '../src/pull-requests/pull-request-answer.ts';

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
        typeof answers === 'string' ? answers : { seen: new Map(), refused: new Set(), ...answers },
      );
    },
    close: () => {
      hub.isClosed = true;
    },
  };
  return hub;
};
