import type { AgreedSignIn } from '../agent.ts';

// The two that Claude names whenever it uses them.
const named = new Set(['ANTHROPIC_API_KEY', 'apiKeyHelper']);

// Whether what Claude says at the start of a turn, its `apiKeySource`, fits what was agreed to.
// It says `none` for a subscription, a token and a cloud, so this catches less than the look
// before each turn. It names a key made at an API account's login also when a subscription is
// used and that key is only kept beside it. Saying nothing is no fit.
export const agreedSource =
  ({ pays }: AgreedSignIn) =>
  (source: unknown): boolean =>
    pays && named.has(pays.name)
      ? source === pays.name
      : source === 'none' || source === '/login managed key';
