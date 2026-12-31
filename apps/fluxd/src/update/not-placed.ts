import { errorCode } from '../error-code.ts';

// - `not_trusted`: what was loaded is not what was signed.
// - `unreachable`: it could not be loaded in time, or was told to stop. Trying later may help.
// - `not_stored`: the disk would not have it.
// - `node_too_old`: no Node was found that it runs on.
// - `does_not_start`: it was tried and did not say its version.
// - `under_way`: somebody else changes what is installed at the moment.
// - `changed`: what is installed is no longer as it was when this was begun.
// - `not_usable`: the program's folder is not as an installation leaves it, or a program that an update needs does not work.
export type WhyNotPlaced =
  | 'not_trusted'
  | 'unreachable'
  | 'not_stored'
  | 'node_too_old'
  | 'does_not_start'
  | 'under_way'
  | 'changed'
  | 'not_usable';

export interface NotPlaced {
  readonly ok: false;
  readonly why: WhyNotPlaced;
  // For the person, as it is. No path of this box is in it, as an app shows it too.
  readonly says: string;
}

const no = (why: WhyNotPlaced, says: string): NotPlaced => ({ ok: false, why, says });

const notTrusted = (version: string): NotPlaced =>
  no('not_trusted', `The files of fluxd ${version} are not the ones that were signed.`);

const unreachable = (version: string): NotPlaced =>
  no('unreachable', `fluxd ${version} could not be loaded. Try again later.`);

const nodeTooOld = (version: string, node: string): NotPlaced =>
  no(
    'node_too_old',
    `fluxd ${version} needs Node ${node} or later, and none was found. Update Node, then try again.`,
  );

const doesNotStart = (version: string, reason: string): NotPlaced =>
  no('does_not_start', `fluxd ${version} does not start on this box. ${reason}`);

const underWay = no(
  'under_way',
  'Another update or a way back is under way on this box, which can take up to 15 minutes. Try again later.',
);

const changed = no(
  'changed',
  'What is installed on this box was changed in the meantime. Try the update again.',
);

const notUsable = (what: string): NotPlaced => no('not_usable', what);

const notStored = (code: string): NotPlaced =>
  no('not_stored', `The disk of this box did not take the update (${code}). Nothing was changed.`);

// What the system says is an answer, and anything else is a fault of fluxd.
const ofError = (error: unknown): NotPlaced => {
  const code = errorCode(error);
  if (code === undefined) throw error;
  return notStored(code);
};

export const notPlaced = {
  notTrusted,
  unreachable,
  nodeTooOld,
  doesNotStart,
  underWay,
  changed,
  notUsable,
  notStored,
  ofError,
} as const;
