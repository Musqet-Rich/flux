import { isBuiltin } from 'node:module';
import type { Rolldown } from 'tsdown';

import { BuildError } from './build-error.ts';

// How a bundle asks for a module while it runs. An `import` at the top is told by the bundler; this
// finds the rest, such as what a package tries to load and does without.
const askedFor = /\b(?:__require|require|import)\(\s*(["'`])([^"'`]+)\1\s*\)/gu;

// The same with a name that is only worked out then, so nobody can tell what it will load.
const notToldYet = /\b__require(?:\.|\((?!\s*["'`]))/u;

// For a build that is to need nothing but Node. It fails if anything else stays outside, and names
// it.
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
  },
});
