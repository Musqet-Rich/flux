import { lstatSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';

const slash = Buffer.from('/');

// In a worktree these go last, in this order: until then git can look at what is left, and ignores the same in it.
const last = ['.gitattributes', '.gitignore', '.git'];
const gitLast = (one: Buffer, other: Buffer): number =>
  last.indexOf(String(one)) - last.indexOf(String(other));

// Deletes this file or folder with all in it. Follows no link, and never goes into another disk: gives the
// places of those, which stay with the folders around them. Throws what the system says, with the path that it
// is about, at the first that cannot be deleted. By bytes, as a name need not be text.
export const deleteTree = (path: string, disk: bigint): string[] => {
  const disks: string[] = [];
  const take = (at: Buffer): boolean => {
    const found = lstatSync(at, { bigint: true, throwIfNoEntry: false });
    if (found === undefined) return true;
    if (found.dev !== disk) {
      disks.push(String(at));
      return false;
    }
    if (!found.isDirectory()) {
      unlinkSync(at);
      return true;
    }
    const names = readdirSync(at, { encoding: 'buffer' }).toSorted(gitLast);
    const gone = names.map((name) => take(Buffer.concat([at, slash, name])));
    if (!gone.every(Boolean)) return false;
    rmdirSync(at);
    return true;
  };
  take(Buffer.from(path));
  return disks;
};
