import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// A release as GitHub's answers have it, with what we ask of it.
export interface Release {
  readonly tag_name: string;
  readonly name: string;
  readonly body: string;
  readonly draft: boolean;
  readonly prerelease: boolean;
  readonly html_url: string;
  // Whether GitHub calls it the latest. This one is not in its answers.
  readonly latest: boolean;
}

export interface Check {
  readonly name: string;
  readonly conclusion: string | null;
}

export interface Stored {
  // The repo with the tags.
  readonly origin: string;
  readonly releases: () => readonly Release[];
  readonly write: (releases: readonly Release[]) => void;
  // The folder with the files of a release.
  readonly assets: (tag: string) => string;
  // Those of every commit.
  readonly checks: () => readonly Check[];
  readonly writeChecks: (checks: readonly Check[]) => void;
}

const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

// What the pretend GitHub keeps, in a folder: `gh` and the server are two programs.
export const stored = (folder: string): Stored => {
  const [releases, checks] = [join(folder, 'releases.json'), join(folder, 'checks.json')];
  return {
    origin: join(folder, '..', 'origin.git'),
    releases: () => read(releases) as readonly Release[],
    write: (all) => {
      writeFileSync(releases, JSON.stringify(all));
    },
    assets: (tag) => join(folder, 'assets', tag),
    checks: () => read(checks) as readonly Check[],
    writeChecks: (all) => {
      writeFileSync(checks, JSON.stringify(all));
    },
  };
};
