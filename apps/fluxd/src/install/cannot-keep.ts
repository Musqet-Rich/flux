import type { InForce } from '../service/in-force.ts';
import { StartError } from '../start-error.ts';
import { boxWords } from './box-words.ts';
import { lineOf } from './line-of.ts';
import { onEnding } from './on-ending.ts';
import { placesIn } from './places-in.ts';
import type { ServiceHere } from './service-here.ts';
import type { ToInstallFluxd } from './to-install.ts';
import { toType } from './to-type.ts';
import type { NotKept } from './why-not-kept.ts';

export interface CannotKeep {
  readonly folder: string;
  readonly why: NotKept;
  // There is a fluxd of an installer, and what its `in-force` says.
  readonly isMend: boolean;
  readonly had: InForce | undefined;
}

// While a fluxd is there, the line that sets the box aside only says so, so that program goes first.
const outOfTheWay = (home: string, service: ServiceHere | undefined): string[] => [
  ...(service?.isOurs === true ? [service.toEnd] : []),
  toType.moveAway(placesIn(home)),
];

// For `--keep-box` with a box that this version cannot go on with: what to type, so that it goes through.
export const cannotKeep = (
  at: ToInstallFluxd,
  service: ServiceHere | undefined,
  { folder, why, isMend, had }: CannotKeep,
): StartError => {
  const says = `This fluxd cannot go on with the box in ${folder}: ${why.says}. Nothing was changed.`;
  const current = had?.current?.version;
  if (why.form === 'earlier' && current !== undefined && current !== at.version) {
    return new StartError(
      `${says} The version that was in force here is fluxd ${current}. To put that one back:\n  ${lineOf({ ...at, version: current }, boxWords.keep)}\nThen type: fluxd update`,
    );
  }
  const aside = lineOf(at, boxWords.aside);
  const orLater = why.form === 'later' ? '\nOr take the line of a later release.' : '';
  if (!isMend) {
    return new StartError(`${says} To set it aside and begin as a new one:\n  ${aside}${orLater}`);
  }
  const lines = [...outOfTheWay(at.home, service), aside].map((line) => `  ${line}`).join('\n');
  const wait = service?.isOurs === true ? `\n${onEnding}` : '';
  return new StartError(
    `${says} To set it aside and begin as a new one, type these, one after the other:\n${lines}${wait}${orLater}`,
  );
};
