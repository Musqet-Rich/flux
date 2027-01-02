import { type BigIntStats, lstatSync, readdirSync } from 'node:fs';

export interface Tree {
  // Where another disk is mounted in it. Nothing in there is looked at.
  readonly disks: readonly string[];
  // How much git ignores in it, and when the last of that was changed. Another text: something came, went or
  // was changed.
  readonly mark: string;
  // What git ignores by its word, and is not there.
  readonly missing: readonly string[];
}

const slash = Buffer.from('/');

// git gives a folder with a slash at its end, and on a Mac each name composed.
const asGit = (name: string): string => name.normalize('NFC').replace(/\/$/u, '');

// All that is in this folder on its disk, as far as it can be read. Follows no link and changes nothing.
// `ignored`: the names in it that git ignores, a whole folder by one name. By bytes, as a name need not be text.
export const treeOf = (folder: string, disk: bigint, ignored: readonly string[] = []): Tree => {
  const names = new Set(ignored.map((name) => asGit(name)));
  const disks: string[] = [];
  let [count, newest] = [0, 0n];
  const look = (at: Buffer, name: string, isIn: boolean): void => {
    const found: BigIntStats | undefined = lstatSync(at, { bigint: true, throwIfNoEntry: false });
    if (found === undefined) return;
    const isIgnored = names.delete(asGit(name)) || isIn;
    if (found.dev !== disk) {
      disks.push(String(at));
      return;
    }
    if (isIgnored) {
      count += 1;
      if (found.ctimeNs > newest) newest = found.ctimeNs;
    }
    if (!found.isDirectory()) return;
    for (const one of readdirSync(at, { encoding: 'buffer' })) {
      const inner = name === '' ? String(one) : `${name}/${String(one)}`;
      look(Buffer.concat([at, slash, one]), inner, isIgnored);
    }
  };
  look(Buffer.from(folder), '', false);
  return { disks, mark: `${String(count)} ${String(newest)}`, missing: [...names] };
};
