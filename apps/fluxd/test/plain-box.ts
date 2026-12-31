import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { OwnFormat } from '../src/aside/match-format.ts';
import { takeFolder } from '../src/aside/take-folder.ts';
import { openDataFolder } from '../src/open-data-folder.ts';
import { tempFolder } from './temp-folder.ts';

export interface PlainBox {
  // Its data folder, and the one that this is in.
  readonly folder: string;
  readonly around: string;
  // Writes files under `around`, and the folders for them.
  readonly put: (files: Readonly<Record<string, string>>) => void;
  // All files under `around`, but for what a cut-off write and the lock leave.
  readonly files: () => Record<string, string>;
  // What a start does before it opens the box, also of a fluxd with another `rcFormat` and after `fluxd
  // update --back`. Gives what it said.
  readonly start: (format?: OwnFormat) => string[];
}

// The files of a box, told apart by its name, in the format that this fluxd says it has.
export const filesOf = (name: string, format: string, at = 'data'): Record<string, string> => ({
  [`${at}/key`]: `{"id":"${name.padEnd(22, '_')}"}`,
  [`${at}/members.db`]: `members of ${name}`,
  [`${at}/attachments/one/picture.png`]: `picture of ${name}`,
  [`${at}/data-format`]: format,
});

const unseen = /(?:fluxd\.lock|\.new)$/u;

// A data folder that has only what the moving of boxes looks at, so a test can have many.
export const plainBox = async (
  onFinished?: Parameters<typeof tempFolder>[0],
): Promise<PlainBox> => {
  const around = await tempFolder(onFinished);
  const folder = join(around, 'data');
  const said: string[] = [];
  const warn = (sentence: string): void => {
    said.push(sentence);
  };
  return {
    folder,
    around,
    put: (files) => {
      for (const [name, text] of Object.entries(files)) {
        mkdirSync(dirname(join(around, name)), { recursive: true });
        writeFileSync(join(around, name), text, { mode: 0o600 });
      }
    },
    files: () =>
      Object.fromEntries(
        readdirSync(around, { recursive: true, encoding: 'utf8' })
          .filter((name) => !unseen.test(name) && statSync(join(around, name)).isFile())
          .toSorted()
          .map((name) => [name, readFileSync(join(around, name), 'utf8')]),
      ),
    start: (format) => {
      const path = openDataFolder({ FLUXD_DATA: folder }, join(around, 'home'), warn);
      takeFolder(path, warn, format ?? { isBack: false })();
      return said.splice(0);
    },
  };
};
