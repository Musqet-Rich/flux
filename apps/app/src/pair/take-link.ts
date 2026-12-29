import type { PairingLink } from '@flux/protocol';
import { pairingLink } from '@flux/protocol';

export interface LinkPage {
  location: Pick<Location, 'href' | 'hash' | 'pathname'>;
  history: Pick<History, 'replaceState'>;
}

// The pairing link the page was opened with, if it was, or `bad_link` for one that is not whole. It is
// taken out of the address before anything else is done, and so out of what the page itself and the
// way back can see. The browser's own files of its history may still hold it, which no page can
// change (3-security, section 4).
export const takeLink = ({ location, history }: LinkPage): PairingLink | 'bad_link' | undefined => {
  const { href, hash, pathname } = location;
  // What the app writes there itself starts with a slash.
  if (hash === '' || hash.startsWith('#/')) return undefined;
  history.replaceState(null, '', pathname);
  return pairingLink.read(href) ?? 'bad_link';
};
