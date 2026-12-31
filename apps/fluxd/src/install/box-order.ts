import { StartError } from '../start-error.ts';
import { releaseSource } from '../update/release-source.ts';
import { boxText } from './box-text.ts';
import { boxWords } from './box-words.ts';
import type { BoxThere } from './look-at-box.ts';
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

const lineOf = ({ version, source = releaseSource }: ToInstallFluxd, word: string): string =>
  `curl -fsSL --proto '=https' ${source.files}/v${version}/install.sh | sh -s -- ${word}`;

// Refuses unless it may go on with what is in the data folder.
const decide = (
  at: ToInstallFluxd,
  service: ServiceHere | undefined,
  { box, word }: { readonly box: BoxThere; readonly word: BoxWord | undefined },
): void => {
  if (box.isBox && word === undefined) {
    throw new StartError(boxText.inTheWay(box, (one) => lineOf(at, one)));
  }
  const running = { data: box.folder, home: at.home, isKept: word === boxWords.keep };
  if (word !== boxWords.keep) {
    if (box.isBox) refuseRunning(running, service);
    return;
  }
  if (!box.isBox) {
    throw new StartError(
      `There is no box in ${box.folder} to go on with. Nothing was changed. To begin as a new one, type the line without ${word}.`,
    );
  }
  if (box.whyNotKept !== undefined) {
    throw new StartError(
      `This fluxd cannot go on with the box in ${box.folder}: ${box.whyNotKept}. Nothing was changed. To set it aside and begin as a new one:\n  ${lineOf(at, boxWords.aside)}`,
    );
  }
  refuseRunning(running, service);
};

export const boxOrder: { read: typeof wordOf; check: typeof decide } = {
  read: wordOf,
  check: decide,
};
