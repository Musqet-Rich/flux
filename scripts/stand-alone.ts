import { readdirSync, readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { join } from 'node:path';
import type { Rolldown } from 'tsdown';

import { BuildError } from './build-error.ts';
import { readManifest } from './read-manifest.ts';

// How a bundle asks for a module while it runs. An `import` at the top is told by the bundler; this
// finds the rest, such as what a package tries to load and does without.
const askedFor = /\b(?:__require|require|import)\(\s*(["'`])([^"'`]+)\1\s*\)/gu;

// The same with a name that is only worked out then, so nobody can tell what it will load.
const notToldYet = /\b__require(?:\.|\((?!\s*["'`]))/u;

// The folder of the package that a bundled file is from. Nothing for our own files.
const packageOf = (file: string): string | undefined =>
  /^.*[/\\]node_modules[/\\](?:@[^/\\]+[/\\])?[^/\\]+(?=[/\\])/u.exec(file)?.[0];

const noticeOf = (folder: string): string => {
  const { name, version } = readManifest(folder);
  const file = readdirSync(folder).find((one) => /^licen[cs]e(?:\.\w+)?$/iu.test(one));
  if (file === undefined) throw new BuildError(`${name} has no licence that could go with it.`);
  return `${name} ${version}\n\n${readFileSync(join(folder, file), 'utf8').trim()}\n`;
};

// For a build that is to need nothing but Node. It fails if anything else stays outside, and names
// it. The licences of the packages that went in are put beside it, as each of them asks for that.
export const standAlone = (): Rolldown.Plugin => ({
  name: 'stand-alone',
  generateBundle(_options, bundle) {
    const chunks = Object.values(bundle).filter((file) => file.type === 'chunk');
    const own = new Set(chunks.map(({ fileName }) => fileName));
    const asked = chunks.flatMap(({ imports, dynamicImports, code }) => [
      ...imports,
      ...dynamicImports,
      ...Array.from(code.matchAll(askedFor), ([, , name = '']) => name),
    ]);
    const outside = new Set(asked.filter((name) => !isBuiltin(name) && !own.has(name)));
    if (outside.size > 0) {
      throw new BuildError(`It would not run alone, as it needs ${[...outside].join(', ')}.`);
    }
    if (chunks.some(({ code }) => notToldYet.test(code))) {
      throw new BuildError('It works out the name of a module only while it runs.');
    }
    const packages = new Set(
      chunks.flatMap(({ moduleIds }) => moduleIds.map((id) => packageOf(id) ?? '')),
    );
    packages.delete('');
    if (packages.size === 0) return;
    const notices = Array.from(packages, (folder) => noticeOf(folder)).toSorted();
    this.emitFile({
      type: 'asset',
      fileName: 'licences.txt',
      source: `These packages are part of this program.\n\n${notices.join('\n')}`,
    });
  },
});
