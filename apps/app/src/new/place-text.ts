import type { FoundSignIn } from '@flux/protocol';

// Where something was found, for after "in". What the box calls a place is a file, or a word for
// what is in no file.
export const placeText = ({ from, place }: Pick<FoundSignIn, 'from' | 'place'>): string =>
  from === 'environment' ? 'the environment that fluxd runs in' : place;
