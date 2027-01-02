import { renameSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { gitRecord } from './git-record.ts';
import { inBatches } from './in-batches.ts';
import type { InTurn } from './in-turn.ts';
import type { Git } from './open-git.ts';
import type { OwnWorktrees } from './own-worktrees.ts';
import { RepoError } from './repo-error.ts';

// git shows it to whoever tries to remove or move one. A later fluxd knows its own locks by it, so it stays
// as it is.
const reason = 'A Flux session uses it';

export interface LockParts {
  readonly git: Git;
  readonly places: OwnWorktrees;
  readonly inTurn: InTurn;
}

// Whether the repo gave an answer. If not, whatever else there is to do in it can wait.
type Answered = boolean;

interface Asked {
  readonly isDone: boolean;
  readonly isAnswered: Answered;
}

// In the folder of the worktrees, as the repo may be on a drive that gives no answer.
const askRepo = async (
  own: string,
  parts: LockParts,
  ...args: readonly string[]
): Promise<Asked> => {
  const { git, places } = parts;
  const { how } = await git.run(places.top, [`--git-dir=${gitRecord.commonOf(own)}`, ...args]);
  return { isDone: how === 'done', isAnswered: how !== 'late' };
};

// Where git takes this worktree to be, and its lock. Nothing if git does not know it, or takes it to be where
// fluxd did not make it: then somebody moved it, or this is a copy of the data folder and the worktree in
// the other one is meant, also if that is on a disk that is away.
const recordOf = async (
  { places }: LockParts,
  own: string,
  folder: string,
): ReturnType<typeof gitRecord.read> => {
  const record = await gitRecord.read(own);
  if (!record || !places.isNameOf(basename(record.at), folder)) return undefined;
  const top = dirname(record.at);
  if (gitRecord.isSame(top, await realpath(places.top))) return record;
  const noted = places.notes.of(folder);
  const hasMoved =
    noted !== undefined &&
    gitRecord.isSame(dirname(noted.at), top) &&
    noted.top === places.notes.top() &&
    !places.isThere(join(top, basename(folder)));
  return hasMoved ? record : undefined;
};

const lockAt = (parts: LockParts, own: string, at: string): Promise<Asked> =>
  askRepo(own, parts, 'worktree', 'lock', '--reason', reason, '--', at);

const putIn = async (parts: LockParts, folder: string): Promise<Answered> => {
  const { places } = parts;
  const place = await realpath(
    places.isThere(folder) ? folder : join(places.top, basename(folder)),
  );
  const link = await gitRecord.link(place);
  if (!link) return true;
  const { own, stamp } = link;
  const asked = await askRepo(own, parts, 'rev-parse', '--git-dir');
  if (!asked.isDone) return asked.isAnswered;
  const record = await recordOf(parts, own, folder);
  if (!record) return true;
  let { at } = record;
  if (basename(at) !== basename(folder)) {
    // It was just made and has its place now, or a fluxd was about to have git forget it and it is back.
    await gitRecord.lead(own, place);
    at = place;
  }
  if (record.lock === undefined) {
    const locked = await lockAt(parts, own, at);
    if (!locked.isDone) return locked.isAnswered;
  } else if (record.lock !== reason) return true;
  places.notes.write(folder, { own, at, stamp, top: places.notes.top() });
  return true;
};

// Deleting is left to git, which would also take away a clean folder that is back at its place, with all
// that it ignores. So git is first told that the worktree is at a place where nothing ever is.
const forgetIn = async (parts: LockParts, own: string, folder: string): Promise<Answered> => {
  const { places } = parts;
  // Looked at now, and in both places that it can have: the wait for the turn may have been long.
  if (!places.isGone(folder)) return true;
  places.notes.begin(folder, own);
  const asked = await askRepo(own, parts, 'rev-parse', '--git-dir');
  if (!asked.isDone) return asked.isAnswered;
  const record = await recordOf(parts, own, folder);
  if (!record) {
    places.notes.drop(folder);
    return true;
  }
  if (record.lock !== undefined && record.lock !== reason) return true;
  const nowhere = places.nowhere(await realpath(places.top), folder);
  await gitRecord.lead(own, nowhere);
  if (!places.isGone(folder)) return putIn(parts, folder);
  if (record.lock !== undefined) {
    const unlocked = await askRepo(own, parts, 'worktree', 'unlock', '--', nowhere);
    if (!unlocked.isDone) return unlocked.isAnswered;
    if (!places.isGone(folder)) return putIn(parts, folder);
  }
  const removed = await askRepo(own, parts, 'worktree', 'remove', '--', nowhere);
  if (removed.isDone) places.notes.drop(folder);
  return removed.isAnswered;
};

const neverRejects = async (step: Promise<Answered>): Promise<Answered> => {
  try {
    return await step;
  } catch {
    // Such as a full disk, or a folder for the worktrees that is gone as well.
    return true;
  }
};

// Each starts git a few times.
const atOnce = 4;

// One after the other in one repo, until it gives no answer: then the rest waits for the next fluxd. So a
// drive that hangs keeps neither other repos waiting, nor for long whoever wants a new worktree in this one.
const untilLate = async (steps: readonly (() => Promise<Answered>)[]): Promise<void> => {
  const [step, ...more] = steps;
  if (!step) return;
  if (await neverRejects(step())) await untilLate(more);
};

const inRepo = (
  { inTurn }: LockParts,
  common: string,
  steps: readonly (() => Promise<Answered>)[],
): Promise<void> => untilLate(steps.map((step) => () => inTurn(common, step)));

// Where git takes one that was being made to be, if that is its place here, or one at which nothing is, as
// after the data folder was moved. In a copy of the data folder the one in the other is meant.
const makingAt = async (
  { places }: LockParts,
  own: string,
  folder: string,
): Promise<string | undefined> => {
  const at = (await gitRecord.read(own))?.at;
  if (at === undefined || basename(at) !== basename(folder)) return undefined;
  const isHere = gitRecord.isSame(dirname(at), await realpath(places.top));
  return isHere || !places.isThere(at) ? at : undefined;
};

const forgetMakingIn = async (parts: LockParts, own: string, folder: string): Promise<boolean> => {
  if (!(await askRepo(own, parts, 'rev-parse', '--git-dir')).isDone) return false;
  if ((await makingAt(parts, own, folder)) === undefined) return true;
  // git would delete what it finds there, with any disk in it. So it is led to where nothing is, under the same
  // name, by which the next one goes on with it after a stop.
  const nowhere = join(folder, basename(folder));
  await gitRecord.lead(own, nowhere);
  const args = ['worktree', 'remove', '--force', '--force', '--', nowhere];
  return (await askRepo(own, parts, ...args)).isDone;
};

const giveItsPlace = (places: OwnWorktrees, made: string, path: string): string => {
  // To rename a folder replaces an empty one without a word. So fluxd looks right before it, and does nothing
  // else in between. Another program still could, and would lose no more than the empty folder it made.
  const folder = places.freeFor(path);
  try {
    renameSync(made, folder);
  } catch (error) {
    throw new RepoError(
      `The new worktree could not be put in its place (${errorCode(error) ?? 'unknown'}). See whether fluxd may write in ${places.top} on this box.`,
    );
  }
  return folder;
};

export const worktreeLock = {
  isOurs: (lock: string | undefined): boolean => lock === reason,

  // Whether somebody else has locked the worktree of which git keeps this.
  isByOther: async (own: string): Promise<boolean> => {
    const lock = await gitRecord.lockOf(own);
    return lock !== undefined && lock !== reason;
  },

  // Gives a worktree that was just made its place, in one go, and has git know and lock it there. It is
  // locked before, so that git does not forget it in between if another tool runs `git worktree prune`.
  // Rejects with RepoError if it cannot have its place, and never after that: one that could not be locked works all the same, and the next fluxd tries
  // again. For whoever has the turn in its repo.
  place: async (parts: LockParts, made: string, path: string): Promise<string> => {
    const { places } = parts;
    const link = await gitRecord.link(made);
    if (link) await lockAt(parts, link.own, made);
    const folder = giveItsPlace(places, made, path);
    await neverRejects(
      (async () => {
        // So it can be forgotten even if all else here fails.
        if (link) places.notes.begin(folder, link.own);
        return putIn(parts, folder);
      })(),
    );
    return folder;
  },

  // Has git forget a worktree whose folder is gone, so that its branch is free for others. Only our own lock
  // is taken off. If the folder is back before that, all stays as it was. If it comes back later, its files
  // stay, but what was staged in it can be lost, and git may know it no more. Never rejects: what cannot be
  // done now is tried again by the next fluxd.
  forget: async (parts: LockParts, own: string, folder: string): Promise<void> => {
    await inRepo(parts, gitRecord.commonOf(own), [() => forgetIn(parts, own, folder)]);
  },

  // The same for all earlier ones of the session of this folder in one repo, for whoever has the turn there.
  forgetEarlier: async (parts: LockParts, common: string, folder: string): Promise<void> => {
    const { notes, notedLike } = parts.places;
    const steps = notedLike(folder).flatMap((was) => {
      const own = notes.of(was)?.own;
      const isHere = own !== undefined && gitRecord.isSame(gitRecord.commonOf(own), common);
      return isHere ? [() => forgetIn(parts, own, was)] : [];
    });
    await untilLate(steps);
  },

  // Whether the repo of this one gives an answer. Also if it is of none.
  isAnswered: async (parts: LockParts, folder: string): Promise<boolean> => {
    const link = await gitRecord.link(folder);
    return !link || (await askRepo(link.own, parts, 'rev-parse', '--git-dir')).isDone;
  },

  // Has git forget one whose making did not come to its end, while its folder is still there, as only that says
  // where the repo is. Gives whether git knows it no more.
  forgetMaking: async (parts: LockParts, folder: string): Promise<boolean> => {
    const link = await gitRecord.link(folder);
    if (!link) return true;
    const { own } = link;
    return parts.inTurn(gitRecord.commonOf(own), () => forgetMakingIn(parts, own, folder));
  },

  // The same for one that somebody has deleted by hand, if its note says where the repo is.
  forgetLost: async (parts: LockParts, folder: string): Promise<void> => {
    const note = parts.places.notes.of(folder);
    if (note) await worktreeLock.forget(parts, note.own, folder);
  },

  // At the start: has git forget those that are lost, and locks those of the others that fluxd has not locked
  // yet. One that it has locked once is not asked for again, so that whoever unlocks one is not overruled.
  // But one that was made at the same place since, such as by an earlier version, is another one.
  catchUp: async (
    parts: LockParts,
    { lost, standing }: Readonly<Record<'lost' | 'standing', readonly string[]>>,
  ): Promise<void> => {
    const { notes } = parts.places;
    const toForget = lost.flatMap((folder) => {
      const own = notes.of(folder)?.own;
      return own === undefined ? [] : [{ own, step: () => forgetIn(parts, own, folder) }];
    });
    const links = await inBatches(standing, atOnce, async (folder) => {
      const link = await gitRecord.link(folder);
      const note = notes.of(folder);
      return link && (note?.own !== link.own || note.stamp !== link.stamp)
        ? [{ own: link.own, step: () => putIn(parts, folder) }]
        : [];
    });
    const repos = Map.groupBy([...toForget, ...links.flat()], ({ own }) => gitRecord.commonOf(own));
    await inBatches([...repos], atOnce, ([common, all]) =>
      inRepo(
        parts,
        common,
        all.map(({ step }) => step),
      ),
    );
  },
};
