import type { Account } from '@flux/protocol';

// Who pays for an account, in a sentence.
export const accountPays = (type: Account['type'] | undefined): string => {
  if (type === 'subscription') return 'A subscription. It does not cost per use.';
  return type === 'api'
    ? 'An API account. It costs per use.'
    : 'This app does not know who pays for it.';
};
