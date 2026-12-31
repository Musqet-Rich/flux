import { BuildError } from '../build-error.ts';
import type { GitHub } from './connect-github.ts';

export type Files = ReadonlyMap<string, Uint8Array>;

export interface Tagged {
  readonly github: GitHub;
  readonly tag: string;
  // In full, as the operator was given it. All else is held against this one.
  readonly commit: string;
}

const checkCommit = ({ github, tag, commit }: Tagged): void => {
  const there = github.commitOf(tag);
  if (there !== commit) throw new BuildError(`At GitHub ${tag} is at ${there}, not at ${commit}.`);
};

const checkDraft = ({ github, tag }: Tagged): void => {
  const [release, ...more] = github.releases(tag);
  if (release === undefined) throw new BuildError(`${tag} has no draft at GitHub.`);
  if (more.length > 0) throw new BuildError(`${tag} has more than one release at GitHub.`);
  if (!release.draft) throw new BuildError(`${tag} is published already.`);
  if (!release.prerelease) throw new BuildError(`${tag} is not marked as a prerelease.`);
};

const isPublic = ({ github, tag }: Tagged): boolean =>
  github.releases(tag).some(({ draft }) => !draft);

const compareFiles = (expected: Files, found: Files, more = ''): void => {
  const names = [...new Set([...expected.keys(), ...found.keys()])].filter((name) => {
    const [one, other] = [expected.get(name), found.get(name)];
    return one === undefined || other === undefined || Buffer.compare(one, other) !== 0;
  });
  if (names.length === 0) return;
  throw new BuildError(`What GitHub has is not what was built here: ${names.join(', ')}.${more}`);
};

// While V3 has candidates only, the latest release is one of V2, which its boxes go by.
const latestOfV2 = (github: GitHub): string => {
  const latest = github.latest();
  if (/^v2\.\d+\.\d+$/u.test(latest)) return latest;
  throw new BuildError(`GitHub says that the latest release is "${latest}", which is none of V2.`);
};

// What GitHub has, held against what it should have. Each stops with what is wrong.
export const againstGitHub = { checkCommit, checkDraft, isPublic, compareFiles, latestOfV2 };
