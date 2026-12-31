import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Rolldown } from 'tsdown';

import { BuildError } from './build-error.ts';
import { readManifest } from './read-manifest.ts';

// The folder of the package that a bundled file is from. Nothing for our own files. A bundler puts a
// zero byte before the name of a file that it made of another.
const packageOf = (file: string): string | undefined =>
  /^\0?(.*[/\\]node_modules[/\\](?:@[^/\\]+[/\\])?[^/\\]+)(?=[/\\])/u.exec(file)?.[1];

const noticeOf = (folder: string): string => {
  const { name, version } = readManifest(folder);
  const file = readdirSync(folder).find((one) => /^licen[cs]e(?:\.\w+)?$/iu.test(one));
  if (file === undefined) throw new BuildError(`${name} has no licence that could go with it.`);
  return `${name} ${version}\n\n${readFileSync(join(folder, file), 'utf8').trim()}\n`;
};

// Puts the licences of the packages that went into a build beside it, as each of them asks for that.
// Two builds into one folder each need a name of their own.
export const writeLicences = (fileName = 'licences.txt'): Rolldown.Plugin => ({
  name: 'write-licences',
  generateBundle(_options, bundle) {
    const packages = new Set<string>();
    for (const file of Object.values(bundle)) {
      for (const id of file.type === 'chunk' ? file.moduleIds : []) {
        const folder = packageOf(id);
        if (folder !== undefined) packages.add(folder);
      }
    }
    if (packages.size === 0) return;
    const notices = Array.from(packages, (folder) => noticeOf(folder)).toSorted();
    this.emitFile({
      type: 'asset',
      fileName,
      source: `These packages are part of this program.\n\n${notices.join('\n')}`,
    });
  },
});
