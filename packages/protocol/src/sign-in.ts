import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// A sign-in that Claude would use though nobody picked it (5-accounts, 3.6). It goes to every full
// box, so it says what the thing is called and where it is, and never what is in it. There is no
// field for a value: whoever fills these in must not put one in `name` or `place` either.

// A server address without its path, which may hold a secret.
export interface ServerAddress {
  // Scheme, host and port, as `URL.origin` writes them: `https://gateway.example.com:8443`.
  origin: string;
  hasPath: boolean;
  // 32 bytes in base64url, of the whole address. Only the box that found it compares it, so it
  // can be an HMAC with a key of that box, which nobody else can test guesses against.
  hash: string;
}

export interface FoundAddress {
  // `null` if it is no `http` or `https` address.
  origin: string | null;
  hasPath: boolean;
  // `null` if it cannot be agreed to: it has a user name, password, query or fragment, or no
  // origin. An answer needs both, so there is none that says yes to it.
  hash: string | null;
}

export interface FoundSignIn {
  // Of the name and the place, and the last part of the name of the setting with the answer.
  id: string;
  // Such as `ANTHROPIC_API_KEY`. Who pays follows from it; if the app does not know it, it shows
  // "not known".
  name: string;
  // For a repo's file, the name of the repo and the file, not the worktree.
  place: string;
  // Only if what was found is an address.
  address?: FoundAddress | null | undefined;
}

// Without the id, which is in the name of the setting.
export interface SignInAnswer {
  // Use what was found, or the account that was picked.
  answer: 'use' | 'picked';
  name: string;
  place: string;
  // What the answer is about. Another address is asked about again.
  address?: ServerAddress | null | undefined;
}

const { isShape, isOneOf, isMaybe, isEither, isList, isText, isBoolean } = guards;

const isNull = (value: unknown): value is null => value === null;
const isName = isText(300);
// A repo's name or a folder, and a file in it.
const isPlace = isText(8192);

// Only an address that is its own origin has nothing else in it. Other letters than ASCII are
// written as `xn--`, so a person sees where their sign-in would go.
const isOrigin: Guard<string> = (value): value is string =>
  isText(300)(value) &&
  /^https?:/u.test(value) &&
  URL.canParse(value) &&
  new URL(value).origin === value;

const isFound = isShape<FoundSignIn>({
  id: ids.isRandom,
  name: isName,
  place: isPlace,
  address: isMaybe(
    isShape<FoundAddress>({
      origin: isEither(isNull, isOrigin),
      hasPath: isBoolean,
      hash: isEither(isNull, ids.isKey),
    }),
  ),
});

export const signIn: {
  isFoundList: Guard<FoundSignIn[]>;
  isAnswer: Guard<SignInAnswer>;
} = {
  // What is found together is one question. A repo can name any number of things, so a box sends
  // the first 20, and asks about the rest when it looks again after the answer.
  isFoundList: isList(isFound, 20),
  isAnswer: isShape<SignInAnswer>({
    answer: isOneOf(['use', 'picked']),
    name: isName,
    place: isPlace,
    address: isMaybe(
      isShape<ServerAddress>({ origin: isOrigin, hasPath: isBoolean, hash: ids.isKey }),
    ),
  }),
};
