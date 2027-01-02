import type { PairingLink } from '@flux/protocol';
import { pairingLink } from '@flux/protocol';

// The link that `fluxd pair` shows, in all that is on the screen. Not a test itself.
export const linkIn = (screen: string): PairingLink => {
  const [written] = /https?:\S+#\S+/u.exec(screen) ?? [];
  const link = pairingLink.read(written);
  if (link === undefined) throw new Error('the terminal shows no link');
  return link;
};
