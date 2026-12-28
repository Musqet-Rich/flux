import { createHmac } from 'node:crypto';

import type { RoutingSignIn } from '../agent.ts';

type AddressParts = Pick<
  Extract<RoutingSignIn, { kind: 'address' | 'proxy' }>,
  'origin' | 'hasPath' | 'hash'
>;

// What may be told of a server address. Any other part of it can hold a secret. `boxKey` is
// known to this box only.
export const describeAddress = (address: string, boxKey: Uint8Array): AddressParts => {
  const url = URL.parse(address);
  if (!url || url.host === '') return { origin: 'not a readable address', hasPath: false };
  const secret = [url.username, url.password, url.search, url.hash].some((part) => part !== '');
  return {
    origin: `${url.protocol}//${url.host}`,
    hasPath: url.pathname !== '/' && url.pathname !== '',
    ...(!secret && { hash: createHmac('sha256', boxKey).update(address).digest('hex') }),
  };
};
