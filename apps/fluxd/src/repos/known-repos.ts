import { type BoxRepo, type Repo, repoName } from '@flux/protocol';
import { realpath } from 'node:fs/promises';

import type { AboutRepo } from './about-repo.ts';
import { aboutRepo } from './about-repo.ts';
import type { ClonePlace } from './clone-repo.ts';
import { cloneRepo } from './clone-repo.ts';
import { findRepos } from './find-repos.ts';
import { halfClones } from './half-clones.ts';
import type { Git, GitRun } from './open-git.ts';
import { inBatches } from './in-batches.ts';
import { namedRepo } from './named-repo.ts';
import { RepoError } from './repo-error.ts';

export interface Looked {
  readonly repos: readonly AboutRepo[];
  // There may be more.
  readonly isCut: boolean;
}

const atOnce = 8;

const withName = (repos: readonly AboutRepo[], name: string): AboutRepo | undefined =>
  repos.find(({ remote }) => remote?.names.some((one) => repoName.isSame(one, name)) === true);

// The repos in one folder, looked for anew each time, as a person may add and take away some.
export class KnownRepos {
  readonly #git: Git;
  readonly #place: ClonePlace;
  // By name, in small letters, so that two who want one get one clone.
  readonly #wanted = new Map<string, Promise<AboutRepo>>();
  #looking: Promise<Looked> | undefined;
  readonly #ending = new AbortController();
  // What an earlier fluxd had not finished goes at the start, as it may be large.
  readonly #clearedAtStart: Promise<void>;
  #cleared: Promise<void> | undefined;

  constructor(git: Git, place: ClonePlace) {
    this.#git = git;
    this.#place = { ...place, signal: this.#ending.signal };
    this.#clearedAtStart = this.#clear();
  }

  // Looks no further.
  close(): void {
    this.#ending.abort();
  }

  // Those who ask while it looks get the same answer.
  async all(): Promise<Looked> {
    this.#looking ??= this.#look();
    try {
      return await this.#looking;
    } finally {
      this.#looking = undefined;
    }
  }

  // As they are named to others.
  async list(): Promise<{ repos: BoxRepo[]; cut?: boolean }> {
    const { repos, isCut } = await this.all();
    return { repos: namedRepo.list(this.#place.box, repos), ...(isCut && { cut: true }) };
  }

  nameOf(repo: Pick<AboutRepo, 'folder' | 'remote'>): Repo {
    return namedRepo.of(this.#place.box, repo);
  }

  // The one of this name, cloned if it is not here. Rejects with RepoError.
  named(name: string, mark: GitRun['mark']): Promise<AboutRepo> {
    const key = name.toLowerCase();
    const getting = this.#wanted.get(key) ?? this.#get(name, mark);
    this.#wanted.set(key, getting);
    return getting;
  }

  // The one of this name, if a look at the folder finds it.
  async here(name: string): Promise<AboutRepo | undefined> {
    return withName((await this.all()).repos, name);
  }

  // The one in this folder. Rejects with RepoError.
  async in(folder: string): Promise<AboutRepo> {
    const real = await realpath(folder).catch(() => folder);
    const about = await aboutRepo(this.#git, real);
    if (about === undefined) throw new RepoError(`There is no git repo in ${folder}.`);
    return about;
  }

  #clear(): Promise<void> {
    return halfClones.clear(this.#place.top, this.#place.box);
  }

  async #look(isWhole = false): Promise<Looked> {
    const { folders, isCut } = await findRepos({ ...this.#place, isWhole });
    const all = await inBatches(folders, atOnce, (folder) => aboutRepo(this.#git, folder));
    return { repos: all.filter((one) => one !== undefined), isCut };
  }

  async #get(name: string, mark: GitRun['mark']): Promise<AboutRepo> {
    try {
      const { repos, isCut } = await this.#look();
      const here = withName(repos, name);
      if (here) return here;
      // One that was not come to in time is not to be cloned a second time.
      const later = isCut ? withName((await this.#look(true)).repos, name) : undefined;
      return later ?? (await this.#clone(name, mark));
    } finally {
      this.#wanted.delete(name.toLowerCase());
    }
  }

  async #clone(name: string, mark: GitRun['mark']): Promise<AboutRepo> {
    await this.#clearedAtStart;
    // Once more: at the start a git of that fluxd may still have been at work.
    await (this.#cleared ??= this.#clear());
    const about = await aboutRepo(this.#git, await cloneRepo(this.#git, this.#place, name, mark));
    if (about?.remote === undefined) throw new RepoError('What was cloned is no repo.');
    return about;
  }
}
