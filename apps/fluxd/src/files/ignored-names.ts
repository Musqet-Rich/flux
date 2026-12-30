import { mustBeDone } from '../changes/must-be-done.ts';
import type { PathBytes } from '../changes/path-text.ts';
import { pathText } from '../changes/path-text.ts';
import { lookOnly } from '../repos/look-only.ts';
import type { Git } from '../repos/open-git.ts';
import type { Ran } from '../repos/run-program.ts';
import { saysNoRepo } from '../repos/says-no-repo.ts';
import { cannotTell } from './cannot-tell.ts';
import { ownRepo } from './own-repo.ts';

export interface NamesIn {
  // Of the session.
  readonly folder: string;
  // From there to the one that has the names.
  readonly parts: readonly PathBytes[];
  readonly names: readonly PathBytes[];
}

const noFiles = /must be run in a work tree/iu;
// It only warns of a list of names that it cannot read, and goes on as if there was none. One that is
// a link it never follows, so that is no fault of the disk.
const noRules = /unable to access '.*': (?!too many levels of symbolic links)/iu;

// A program can only be started in a folder whose name is UTF-8. From there on the names are longer.
const startOf = ({ folder, parts }: NamesIn): { cwd: string; depth: number; before: PathBytes } => {
  const plain = parts.map((part) => pathText.utf8(part));
  const odd = plain.findIndex((part) => part === undefined);
  const depth = odd === -1 ? parts.length : odd;
  const below = parts.slice(depth).map((part) => `${part}/`);
  return {
    cwd: [folder, ...plain.slice(0, depth)].join('/'),
    depth,
    before: `./${below.join('')}`,
  };
};

// How many folders the repo that git finds is above. Nothing if it finds none, or not its files.
const upTo = ({ how, output }: Ran): number | undefined =>
  how === 'done' ? output.split('../').length - 1 : undefined;

// Those that git ignores there, by the rules of whatever repo the folder is in. None in no repo. One
// that git knows is not ignored, whatever the rules say. Rejects with RepoError, also if there is a
// repo that git does not take for one.
export const ignoredNames = async (
  git: Git,
  asked: NamesIn,
  until: number,
): Promise<ReadonlySet<PathBytes>> => {
  const { cwd, depth, before } = startOf(asked);
  const run = (at: string, args: readonly string[], input = ''): Promise<Ran> =>
    git.run(at, [...lookOnly.args, ...args], {
      within: Math.max(until - Date.now(), 1),
      mark: lookOnly.mark,
      isBytes: true,
      input,
    });
  const input = asked.names.map((name) => `${before}${name}\0`).join('');
  const [ran, top, own] = await Promise.all([
    run(cwd, ['check-ignore', '-z', '--stdin'], input),
    run(cwd, ['rev-parse', '--show-cdup']),
    ownRepo(asked.folder, asked.parts),
  ]);
  const isNoRepo =
    ran.how === 'missing' ||
    (ran.how === 'failed' && (saysNoRepo(ran.said) || noFiles.test(ran.said)));
  if (isNoRepo && own === undefined) return new Set();
  if (isNoRepo || noRules.test(ran.said)) throw cannotTell();
  // Its code is 1 if it ignores none.
  if (!(ran.how === 'failed' && ran.code === 1)) mustBeDone(ran);
  const up = upTo(top);
  if (own !== undefined && up !== depth - own) {
    if (top.how === 'late') mustBeDone(top);
    throw cannotTell();
  }
  if (ran.how !== 'done') return new Set();
  // A repo above the folder of the session may ignore all of it, as one for the settings in a home
  // folder does. That is not about what is in here.
  if ((up ?? 0) > depth) {
    const all = await run(asked.folder, ['check-ignore', '--quiet', '--', '.']);
    if (all.how === 'done') return new Set();
  }
  const names = ran.output.split('\0').slice(0, -1);
  return new Set(names.map((name) => name.slice(before.length)));
};
