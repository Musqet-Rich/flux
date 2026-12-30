import { reasonOf } from '../chat/reason-of.ts';

// Why a pairing ended without a new member, for after "Nobody was let in: ".
const ends: ReadonlyMap<string, string> = new Map([
  ['wrong_tries', 'three wrong tries. Somebody who does not have the link may be trying'],
  ['too_many_connections', 'too many connections. Somebody may be trying to get in'],
  ['too_late', 'the ten minutes are over'],
  ['newcomer_left', 'the new member went away'],
  ['refused', 'you said no. If the digits were not the same, somebody else may have the link'],
  ['cancelled', 'it was cancelled'],
  ['removed', 'it was removed before, and needs a new link'],
  ['in_dispute', 'somebody says that it was removed. Run fluxd members on a box to see who'],
  ['other_type', 'it is a member already, of another type'],
  ['not_stored', 'the box could not store it. Its disk may be full'],
  ['away', 'the connection to the box ended, and the link with it'],
  ['not_a_full_box', 'the box that this app is connected to cannot add anybody'],
]);

const ended = (why: string, mayBeIn: boolean): string =>
  mayBeIn
    ? 'The connection to the box ended just after your yes. The new one may be in all the same: look at the list once there is a connection.'
    : `Nobody was let in: ${ends.get(why) ?? reasonOf(why)}.`;

// Said first, before the digits. One that this app does not know is a warning all the same.
const warnings: ReadonlyMap<string, string> = new Map([
  ['says_box', 'Careful: it says that it is a box, and this link is for a phone or browser.'],
  ['says_nothing', 'Careful: it does not say what it is.'],
]);

const warning = (code: string): string =>
  warnings.get(code) ?? 'Careful: the box warns of it, for a reason this app does not know.';

export const letInText: { ended: typeof ended; warning: typeof warning } = { ended, warning };
