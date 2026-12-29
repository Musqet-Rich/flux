import type { SignInFound } from '../agent/agent.ts';

type SignedIn = NonNullable<SignInFound['account']>;

const longest = 300;

// Organisation, email and type together: a team shares one organisation, and one email can be in
// several (5-accounts, 2). Nothing if a part is missing, as then it could be any of them.
export const accountId = ({ organisation, email, pays }: SignedIn): string | undefined => {
  if (organisation === undefined || email === undefined) return undefined;
  const id = [organisation, email, pays].join('/');
  return id.length <= longest ? id : undefined;
};
