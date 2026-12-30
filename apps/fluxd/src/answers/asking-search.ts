import type { FrameError, Requests } from '@flux/protocol';

import { inParts } from './in-parts.ts';
import type { Methods, ReadsFrom } from './reading.ts';

type Answer = Requests['search']['result'];

const parted = (
  answer: Answer | { error: FrameError },
): { parts: Answer[] } | { error: FrameError } => {
  if ('error' in answer) return answer;
  const { hits, ...more } = answer;
  return { parts: inParts(hits).map((part) => Object.assign({ hits: part }, more)) };
};

// Finds messages and titles, for one app: its next question ends the one before.
export const askingSearch = ({ search }: Pick<ReadsFrom, 'search'>): Methods => {
  const ask = search.asker();
  return { search: ({ text }) => ({ later: ask(text).then(parted) }) };
};
