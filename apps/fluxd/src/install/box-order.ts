import type { InForce } from '../service/in-force.ts';
import { StartError } from '../start-error.ts';
import { boxText } from './box-text.ts';
import { boxWords } from './box-words.ts';
import { cannotKeep } from './cannot-keep.ts';
import type { BoxThere } from './look-at-box.ts';
import { lineOf } from './line-of.ts';
import { refuseRunning } from './refuse-running.ts';
import type { ServiceHere } from './service-here.ts';
import type { ToInstallFluxd } from './to-install.ts';

export type BoxWord = (typeof boxWords)[keyof typeof boxWords];

const wordOf = ([word, ...more]: readonly string[]): BoxWord | undefined => {
  if (word === undefined) return undefined;
  if (more.length === 0 && (word === boxWords.keep || word === boxWords.aside)) return word;
  throw new StartError(
    `This takes ${boxWords.keep} or ${boxWords.aside}, or nothing. Nothing was changed.`,
  );
};

export interface Decided {
  readonly box: BoxThere;
  // What was asked for.
  readonly word: BoxWord | undefined;
  // There is a fluxd of an installer already.
  readonly isMend: boolean;
  // What its `in-force` says, if there is one.
  readonly had: InForce | undefined;
}

// Refuses unless it may go on with what is in the data folder.
const decide = (
  at: ToInstallFluxd,
  service: ServiceHere | undefined,
  { box, word, isMend, had }: Decided,
): void => {
  if (box.isBox && word === undefined) {
    throw new StartError(boxText.inTheWay(box, (one) => lineOf(at, one)));
  }
  const running = { data: box.folder, home: at.home, isKept: word === boxWords.keep };
  if (word !== boxWords.keep) {
    if (box.isBox) refuseRunning(running, service);
    return;
  }
  // One that is in force may never have had a box.
  if (!box.isBox && had === undefined) {
    throw new StartError(
      `There is no box in ${box.folder} to go on with. Nothing was changed. To begin as a new one, type the line without ${word}.`,
    );
  }
  if (box.whyNotKept !== undefined) {
    throw cannotKeep(at, service, { folder: box.folder, why: box.whyNotKept, isMend, had });
  }
  refuseRunning(running, service);
};

export const boxOrder: { read: typeof wordOf; check: typeof decide } = {
  read: wordOf,
  check: decide,
};
