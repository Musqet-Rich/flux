import { lstat, realpath, stat } from 'node:fs/promises';
import { basename, dirname } from 'node:path';

import { gitRecord } from './git-record.ts';
import { type LockParts, worktreeLock } from './worktree-lock.ts';

const inRepo = (
  { git, places }: LockParts,
  common: string,
  ...args: readonly string[]
): ReturnType<LockParts['git']['run']> => git.run(places.top, [`--git-dir=${common}`, ...args]);

// Has git forget one whose folder is gone. It has a lock, by git itself or by fluxd.
const forget = async (parts: LockParts, common: string, at: string): Promise<void> => {
  if (parts.places.isThere(at)) return;
  await inRepo(parts, common, 'worktree', 'remove', '--force', '--force', '--', at);
};

// Of a link only the link goes. A disk that somebody has mounted there stays, with all that is on it.
const takeAway = async ({ places }: LockParts, folder: string): Promise<void> => {
  const there = await lstat(folder).catch(() => null);
  if (there?.dev === (await stat(places.top)).dev) await places.clear(folder);
};

// Deletes a worktree whose making did not come to its end, and has git forget it. Only for a folder that
// `makingFor` has named. For whoever has the turn in its repo.
const undo = async (parts: LockParts, folder: string): Promise<void> => {
  const link = await gitRecord.link(folder);
  await takeAway(parts, folder);
  if (!link) return;
  const common = gitRecord.commonOf(link.own);
  if ((await inRepo(parts, common, 'rev-parse', '--git-dir')).how !== 'done') return;
  const record = await gitRecord.read(link.own);
  // The data folder may have moved since, so git may have it at another place.
  if (record && basename(record.at) === basename(folder)) await forget(parts, common, record.at);
};

// Where git takes those to be that there is a folder or a note of. One of them can have its place already,
// and git not know that yet.
const inUse = async ({ places }: LockParts, common: string): Promise<(string | undefined)[]> => {
  const standing = await places.all();
  const links = await Promise.all(standing.map(({ folder }) => gitRecord.link(folder)));
  const owns = [...links, ...places.notes.all().map((folder) => places.notes.of(folder))].flatMap(
    (one) => (one && gitRecord.isSame(gitRecord.commonOf(one.own), common) ? [one.own] : []),
  );
  const records = await Promise.all([...new Set(owns)].map((own) => gitRecord.read(own)));
  return records.map((record) => record?.at);
};

export const unfinished = {
  undo,

  // The same at the start, for one that a fluxd that is gone has left.
  clear: async (parts: LockParts, folder: string): Promise<void> => {
    const link = await gitRecord.link(folder);
    const turn = link ? gitRecord.commonOf(link.own) : folder;
    await parts.inTurn(turn, () => undo(parts, folder));
  },

  // Takes away what is left of those that could not be deleted or forgotten at once: they would keep their
  // space and their branches. For whoever has the turn in this repo, so none of them is being made.
  sweep: async (parts: LockParts, common: string): Promise<void> => {
    const { output } = await inRepo(parts, common, 'worktree', 'list', '--porcelain');
    const top = await realpath(parts.places.top);
    const all = output
      .split('\n\n')
      .map((one) => ({
        at: /^worktree (?<at>.+)$/mu.exec(one)?.groups?.['at'] ?? '',
        lock: /^locked (?<lock>.+)$/mu.exec(one)?.groups?.['lock'],
      }))
      .filter(
        ({ at }) => parts.places.isMaking(basename(at)) && gitRecord.isSame(dirname(at), top),
      );
    if (all.length === 0) return;
    const used = await inUse(parts, common);
    // One gets our lock once it is whole. If its folder is not there it may be in use, in a data folder that
    // was at this path before.
    const left = all.filter(
      ({ at, lock }) =>
        !used.includes(at) && (parts.places.isThere(at) || !worktreeLock.isOurs(lock)),
    );
    await Promise.allSettled(
      left.map(async ({ at }) => {
        await takeAway(parts, at);
        await forget(parts, common, at);
      }),
    );
  },
};
