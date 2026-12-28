import type { PairingEnd } from './pairing-state.ts';

// In plain words. What to do next is the same for all, and stands below it.
export const whyEnded: Record<PairingEnd, string> = {
  bad_link: 'This is not a whole pairing link. Part of it may be missing.',
  used_link: 'This link was tried here before, and each link works once.',
  no_relay: 'The server in the link cannot be reached. This device may be offline.',
  no_box: 'Your computer is not connected. Flux may not be running there.',
  no_answer:
    'Your computer does not answer to this link. It was used before, or it is older than ten minutes.',
  other_version:
    'This app and Flux on your computer do not fit together. Update Flux there, and reload this page.',
  not_let_in:
    'This device was not let in. Somebody said no at the computer, the link was not good any more, or the connection broke.',
  fault: 'Something broke in this page.',
};
