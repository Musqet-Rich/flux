import type { SessionRow } from '@flux/protocol';

import { titleText } from './title-text.ts';

export interface DirectorWords {
  title: string;
  // What it does to the sessions there are.
  about: string;
  action: string;
}

// What is said before a session is made the Director, or with `undefined` before there is none. `any`:
// one that is not chosen yet. `now`: the one that is it.
export const directorWords = (
  next: SessionRow | 'any' | undefined,
  now: SessionRow | undefined,
): DirectorWords => {
  const before = now === undefined ? '' : `“${titleText(now.title)}” becomes an ordinary session`;
  if (next === undefined) {
    return {
      title: 'Have no Director?',
      about: `${before}. The Leads work on and wait for a new Director, and until then no Lead can be opened.`,
      action: 'Have no Director',
    };
  }
  return {
    title: next === 'any' ? 'Choose the Director' : `Make “${titleText(next.title)}” the Director?`,
    about:
      before === '' ? 'The Leads report to it.' : `${before}, and the Leads report to the new one.`,
    action: 'Make it the Director',
  };
};
