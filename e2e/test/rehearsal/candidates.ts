import type { World } from './releasing.ts';
import type { Changes } from './versions.ts';

// The versions of a rehearsal that is about fluxd.

const entry = 'apps/fluxd/src/index.ts';

// While this file is there, `spoilt` does not start. It starts where it is built, or nobody could sign it.
const marker = '/tmp/flux3-rehearsal-does-not-start';
const spoilt: Changes = {
  files: {
    [entry]: (text) =>
      `import { existsSync } from 'node:fs';\nif (existsSync('${marker}')) throw new TypeError('not here');\n${text}`,
  },
};
// It says its version as it is tried, and ends as soon as it is to run.
const dying: Changes = {
  files: {
    [entry]: (text) =>
      `if (process.argv[2] !== '--version') throw new TypeError('a broken one');\n${text}`,
  },
};

// The line that a person finds in the public notes of this version, with this word behind it.
const lineFor = ({ github }: Pick<World, 'github'>, version: string, word?: string): string => {
  const released = github.stored
    .releases()
    .find((one) => one.tag_name === `v${version}` && !one.draft);
  const [, line] = /```sh\n(curl [^\n]* \| sh)\n```/u.exec(released?.body ?? '') ?? [];
  if (line === undefined) throw new TypeError(`the notes of ${version} have no line that installs`);
  return word === undefined ? line : `${line} -s -- ${word}`;
};

export const candidates = {
  first: '3.0.0-rc.901',
  second: '3.0.0-rc.902',
  spoilt: { version: '3.0.0-rc.903', changes: spoilt, marker },
  dying: { version: '3.0.0-rc.904', changes: dying },
  lineFor,
};
