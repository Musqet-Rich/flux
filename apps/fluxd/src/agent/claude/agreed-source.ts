import type { AgreedSignIn } from '../agent.ts';

// The two that Claude names whenever it uses them.
const named = new Set(['ANTHROPIC_API_KEY', 'apiKeyHelper']);
const policies = new Set(['policyHelper', 'policyHelpers']);

// Whether what Claude says at the start of a turn, its `apiKeySource`, fits what was agreed to.
// It says `none` for a subscription, a token and a cloud, so this catches less than the look
// before each turn. It names a key made at an API account's login also when a subscription is
// used and that key is only kept beside it. Saying nothing is no fit.
export const agreedSource =
  ({ pays, beside }: AgreedSignIn) =>
  (source: unknown): boolean => {
    // Whoever agreed to a program that sets the sign-in agreed to whichever it sets.
    if (beside.some(({ name }) => policies.has(name))) return typeof source === 'string';
    return pays && named.has(pays.name)
      ? source === pays.name
      : source === 'none' || source === '/login managed key';
  };
