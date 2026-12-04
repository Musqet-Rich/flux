import { droppedDrafts } from './dropped-drafts.ts';
import { foldedStrips } from './folded-strips.ts';
import { notificationSound } from './notification-sound.ts';
import { sendKey } from './send-key.ts';
import { splitAt } from './split-at.ts';
import type { StoreInternals } from './store-state.ts';
import { switchKey } from './switch-key.ts';

// What this device keeps for itself, apart from the box: its notification sound
// (notification-sound.ts), which Enter sends (send-key.ts), which chord switches session tabs
// (switch-key.ts), where the divider sits on a wide screen (split-at.ts), which sessions'
// agents strips are folded (folded-strips.ts) and which dropped drafts it no longer offers
// (dropped-drafts.ts), for box-link.ts, which reads them once when a connection is adopted and
// hands the sound every live event and context frame. A module of its own only because oxlint's
// `import/max-dependencies` (pedantic) allows box-link ten modules and it already had them; the
// settings and session actions reach the others directly.

const load = async (i: StoreInternals): Promise<void> => {
  await Promise.all([
    notificationSound.load(i),
    sendKey.load(i),
    switchKey.load(i),
    splitAt.load(i),
    foldedStrips.load(i),
    droppedDrafts.load(i),
  ]);
};

export const deviceChoices: {
  load: typeof load;
  sound: typeof notificationSound;
} = { load, sound: notificationSound };
