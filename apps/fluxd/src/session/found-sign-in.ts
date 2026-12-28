import type { FoundSignIn, ServerAddress } from '@flux/protocol';
import { createHash } from 'node:crypto';

import type { SignInFound } from '../agent/agent.ts';

type Found = SignInFound['others'][number];

const longestName = 300;
const longestPlace = 8192;

// An origin that is no `http` or `https` address says nothing to anybody.
const originOf = (origin: string): string | null =>
  /^https?:/u.test(origin) && URL.parse(origin)?.origin === origin ? origin : null;

const addressOf = (one: Found): FoundSignIn['address'] => {
  if (one.kind !== 'address' && one.kind !== 'proxy') return undefined;
  const origin = originOf(one.origin);
  const hash = origin === null ? undefined : one.hash;
  return {
    origin,
    hasPath: one.hasPath,
    hash: hash === undefined ? null : Buffer.from(hash, 'hex').toString('base64url'),
  };
};

const paysByHeaders = (one: Found): boolean => one.kind === 'headers' && one.carriesSignIn;

const describe = (one: Found): FoundSignIn => {
  const place = one.file ?? one.from;
  const address = addressOf(one);
  return {
    // Headers that come to carry a sign-in are another thing to be asked about.
    id: createHash('sha256')
      .update(JSON.stringify([one.name, place, ...(paysByHeaders(one) ? ['pays'] : [])]))
      .digest('base64url'),
    // A repo can name anything, and one that is too long would keep the question from being asked.
    name: one.name.slice(0, longestName),
    place: place.slice(0, longestPlace),
    from: one.from,
    ...(one.kind === 'headers' && { carriesSignIn: one.carriesSignIn }),
    ...(address && { address }),
  };
};

const isSameAddress = (
  found: FoundSignIn['address'],
  answered: ServerAddress | null | undefined,
): boolean => (found?.hash ?? undefined) === (answered?.hash ?? undefined);

// What was found, as the log and the person hear of it: a name and a place, and never a value
// (5-accounts, 3.6). `isSameAddress`: whether an answer is about this address and not another.
export const foundSignIn = { describe, isSameAddress };
