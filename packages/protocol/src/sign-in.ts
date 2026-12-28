import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// A sign-in that Claude would use though nobody picked it (5-accounts, 3.6). It goes to every full
// box, so it says what the thing is called and where it is, and never what is in it. There is no
// field for a value: whoever fills these in must not put one in `name` or `place` either.

export interface FoundSignIn {
  // Of the name and the place, and the last part of the name of the setting with the answer.
  id: string;
  // Such as `ANTHROPIC_API_KEY`.
  name: string;
  // For a repo's file, the name of the repo and the file, not the worktree.
  place: string;
  // Only if an address was found: the one thing that is shown and held as it is.
  address?: string | null | undefined;
}

// Without the id, which is in the name of the setting.
export interface SignInAnswer {
  // Use what was found, or the account that was picked.
  answer: 'use' | 'picked';
  name: string;
  place: string;
  // What the answer is about. Another address is asked about again.
  address?: string | null | undefined;
}

const { isShape, isOneOf, isMaybe, isText, isMatch } = guards;

const isName = isText(300);
// A repo's name or a folder, and a file in it.
const isPlace = isText(8192);

// A user name, a password or a query may be a secret, and so may a fragment, so nothing with one
// is an address here. Plain ASCII only, as a person has to see where their sign-in would go.
const isPlainAddress = isMatch(/^https?:\/\/[\w.:[\]-]+(?:\/[\w.~%!$&'()*+,;=:@/-]*)?$/u);
const isAddress: Guard<string> = (value): value is string =>
  isText(2048)(value) && isPlainAddress(value) && URL.canParse(value);

export const signIn: {
  isAddress: Guard<string>;
  isFound: Guard<FoundSignIn>;
  isAnswer: Guard<SignInAnswer>;
} = {
  isAddress,
  isFound: isShape<FoundSignIn>({
    id: ids.isRandom,
    name: isName,
    place: isPlace,
    address: isMaybe(isAddress),
  }),
  isAnswer: isShape<SignInAnswer>({
    answer: isOneOf(['use', 'picked']),
    name: isName,
    place: isPlace,
    address: isMaybe(isAddress),
  }),
};
