import type { FoundSignIn } from '@flux/protocol';

// Who pays if this is used. `api`: an API account, which costs per use. `account`: the one that is in
// use anyway, as an address only says where its messages go.
export type Payer = 'api' | 'cloud' | 'account' | 'unknown';

type Named = Pick<FoundSignIn, 'name' | 'address' | 'carriesSignIn'>;

const headers: ReadonlySet<string> = new Set(['ANTHROPIC_CUSTOM_HEADERS', 'customHeadersHelper']);

// By its name alone, as a box never says more (5-accounts, 3.6). Of a name that is not known here
// nobody can say who pays, and that is said.
export const payerOf = ({ name, address, carriesSignIn }: Named): Payer => {
  if (address !== undefined && address !== null) return 'account';
  if (name === 'ANTHROPIC_API_KEY' || name === 'apiKeyHelper') return 'api';
  if (name.startsWith('CLAUDE_CODE_USE_')) return 'cloud';
  return headers.has(name) && carriesSignIn === false ? 'account' : 'unknown';
};
