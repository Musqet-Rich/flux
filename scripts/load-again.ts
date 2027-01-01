import type { Plugin } from 'vite';

import { BuildError } from './build-error.ts';

const mark = 'again:';
// Behind the file, where Vite still sees which kind it is.
const inside = '?again';

// Gives `again:./file.ts` as a function that loads that file later, in a file of its own, with what it is
// given behind the address. A browser remembers an address that it could not load a script from, and never
// asks for it again until the page is loaded anew (ADR 0073).
export const loadAgain = (): Plugin => {
  let isBuild = false;
  return {
    name: 'load-again',
    enforce: 'pre',
    configResolved: ({ command }) => {
      isBuild = command === 'build';
    },
    async resolveId(id, from) {
      if (!id.startsWith(mark)) return null;
      const found = await this.resolve(id.slice(mark.length), from, { skipSelf: true });
      if (found === null) throw new BuildError(`There is no file for ${id}.`);
      return `${found.id}${inside}`;
    },
    load(id) {
      if (!id.endsWith(inside)) return null;
      const file = id.slice(0, -inside.length);
      if (!isBuild) return `export default () => import(${JSON.stringify(file)});`;
      // Else Vite leaves out what it exports, as nobody is seen to use it.
      const made = this.emitFile({ type: 'chunk', id: file, preserveSignature: 'strict' });
      return [
        `const address = import.meta.ROLLUP_FILE_URL_${made};`,
        'export default (again) => import(/* @vite-ignore */ address + again);',
      ].join('\n');
    },
  };
};
