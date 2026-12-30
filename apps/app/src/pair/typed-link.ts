import type { PairingLink } from '@flux/protocol';
import { pairingLink } from '@flux/protocol';

import type { LinkPage } from './take-link.ts';

// A pairing link that was put in the field for it, read as one that is opened. That one leads to the
// address it names, so here a link for another address is none (3-security, 3.1).
export const typedLink = (
  { location }: Pick<LinkPage, 'location'>,
  text: string,
): PairingLink | undefined => {
  const link = pairingLink.read(text.trim());
  return link?.relay === new URL(location.href).origin ? link : undefined;
};
