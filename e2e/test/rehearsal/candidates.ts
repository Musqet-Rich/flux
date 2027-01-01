import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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

// The line that our page tells people to type, for this version, with this word behind it.
const lineFor = (version: string, word?: string): string => {
  const page = readFileSync(join(import.meta.dirname, '../../../docs/install.md'), 'utf8');
  const [, line] = /```sh\n(curl [^\n]* \| sh)\n```/u.exec(page) ?? [];
  if (line === undefined) throw new TypeError('docs/install.md has no line that installs fluxd');
  const typed = line.replace(/\/v3\.[^/]+\//u, `/v${version}/`);
  return word === undefined ? typed : `${typed} -s -- ${word}`;
};

export const candidates = {
  first: '3.0.0-rc.901',
  second: '3.0.0-rc.902',
  spoilt: { version: '3.0.0-rc.903', changes: spoilt, marker },
  dying: { version: '3.0.0-rc.904', changes: dying },
  lineFor,
};
