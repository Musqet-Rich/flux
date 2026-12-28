import { createHash } from 'node:crypto';

import type { RoutingSignIn } from '../agent.ts';

type AddressParts = Pick<
  Extract<RoutingSignIn, { kind: 'address' | 'proxy' }>,
  'origin' | 'hasPath' | 'hash' | 'canBeAgreed'
>;

// What may be told of a server address. Any other part of it can hold a secret.
export const describeAddress = (address: string): AddressParts => {
  const hash = createHash('sha256').update(address).digest('hex');
  const url = URL.parse(address);
  if (!url || url.host === '') {
    return { origin: 'not a readable address', hasPath: false, hash, canBeAgreed: false };
  }
  const extra = [url.username, url.password, url.search, url.hash].some((part) => part !== '');
  return {
    origin: `${url.protocol}//${url.host}`,
    hasPath: url.pathname !== '/' && url.pathname !== '',
    hash,
    canBeAgreed: !extra,
  };
};
