import type { SignInFound } from '../agent.ts';
import type { SignInStatus } from './sign-in-status.ts';

// Keys of an API account. A token can be anyone's.
const api = new Set(['ANTHROPIC_API_KEY', 'apiKeyHelper']);

// Who would pay for all that was found taken together. A cloud beats every key and header, and
// a key beats the account.
export const whoPays = (
  others: SignInFound['others'],
  { signedIn, account }: SignInStatus,
): SignInFound['pays'] => {
  if (others.some(({ kind }) => kind === 'cloud')) return 'cloud';
  const unclear = others.some(
    (one) =>
      one.kind === 'other' ||
      (one.kind === 'headers' && one.carriesSignIn) ||
      (one.kind === 'key' && !api.has(one.name)),
  );
  if (unclear) return 'unknown';
  if (others.some(({ kind }) => kind === 'key')) return 'api';
  return account?.pays ?? (signedIn ? 'unknown' : 'nobody');
};
