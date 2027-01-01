import { readFile } from 'node:fs/promises';
import type { Plugin } from 'vite';

import { BuildError } from './build-error.ts';

const ofPackage = /^@phosphor-icons(?:\/|$)/u;
const oneDrawing = /^@phosphor-icons\/core\/(?:regular|fill)\/[a-z-]+\.svg\?path$/u;
// The same two by where a file is, as it can be named by its path too.
const inPackage = /[/\\]@phosphor-icons[/\\]/u;
const oneFile =
  /[/\\]@phosphor-icons[/\\]core[/\\]assets[/\\](?:regular|fill)[/\\][a-z-]+\.svg\?path$/u;
// What no import says: an address in CSS or in code. In CSS it can stand without `url` as well.
const isStyle = /\.css(?:\?|$)/u;
const address = /\burl\(\s*["'`]?[^"'`)]*@phosphor-icons\//iu;
// The whole of a file that is one path and nothing else.
const onePath =
  /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 256 256" fill="currentColor"><path d="([^"]+)"\/><\/svg>\s*$/u;

const refused = (what: string): BuildError =>
  new BuildError(
    `${what} is not for the app: an icon is one file, regular or fill, with ?path (ADR 0072).`,
  );

// Gives `@phosphor-icons/core/regular/plus.svg?path` as the text of its one path (ADR 0072). All
// else of these packages is refused, as their index brings in what it knows of 1,500 icons.
export const iconPath = (): Plugin => ({
  name: 'icon-path',
  enforce: 'pre',
  async resolveId(id, from) {
    if (!ofPackage.test(id)) return null;
    if (!oneDrawing.test(id)) throw refused(id);
    const found = await this.resolve(id.slice(0, -'?path'.length), from, { skipSelf: true });
    if (found === null) throw new BuildError(`There is no icon ${id}.`);
    return `${found.id}?path`;
  },
  async load(id) {
    if (inPackage.test(id) && !oneFile.test(id)) throw refused(id);
    if (!id.endsWith('.svg?path')) return null;
    const file = id.slice(0, -'?path'.length);
    const path = onePath.exec(await readFile(file, 'utf8'))?.[1];
    if (path === undefined) throw new BuildError(`${file} is not one path.`);
    return `export default ${JSON.stringify(path)};`;
  },
  transform(code, id) {
    if (address.test(code) || (isStyle.test(id) && code.includes('@phosphor-icons/')))
      throw refused(`The icon named in ${id}`);
    return null;
  },
});
