import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BuildError } from './build-error.ts';

const frameFile = join(import.meta.dirname, '../apps/fluxd/src/install/frame.sh');

export interface InstallScript {
  readonly version: string;
  // The lowest version of Node that will do.
  readonly node: string;
  readonly starter: string;
  // The bundled installer.
  readonly installer: string;
}

// Puts a file into the frame in the place of its name there. A shell reads it up to the line that ends it,
// so there may be none like that in it.
const fill = (frame: string, name: string, text: string): string => {
  const end = `END_OF_${name}`;
  const [before, after, ...more] = frame.split(`\n${name}\n${end}\n`);
  if (before === undefined || after === undefined || more.length > 0) {
    throw new BuildError(`frame.sh has no single place for ${name}.`);
  }
  if (!text.endsWith('\n') || text.split('\n').includes(end) || text.includes('\0')) {
    throw new BuildError(`${name} cannot be put into a shell script.`);
  }
  return `${before}\n${text}${end}\n${after}`;
};

// The text of `install.sh`: the same for the same parts, wherever it is made.
export const installScript = ({ version, node, starter, installer }: InstallScript): string => {
  // The starter takes only what can be a version. A development build has no other use for it.
  const frame = readFileSync(frameFile, 'utf8')
    .replaceAll('LOWEST_NODE', node)
    .replaceAll('VERSION', version.replace(/-dev.*$/u, ''));
  return fill(fill(frame, 'STARTER', starter), 'INSTALLER', installer);
};
