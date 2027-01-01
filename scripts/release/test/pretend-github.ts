import { type ReleaseToMake, makeManifest } from '../../../apps/fluxd/src/release/make-manifest.ts';
import { releaseFiles } from '../../../apps/fluxd/src/release/release-files.ts';
import { BuildError } from '../../build-error.ts';
import type { GitHub, ReleaseWords } from '../connect-github.ts';

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

const tagged = {
  version: '3.0.0-rc.1',
  commit: 'c0ffee'.padEnd(40, '0'),
  date: '2027-01-31T12:00:00Z',
};
const files: ReadonlyMap<string, Uint8Array> = new Map(
  releaseFiles.made.map((name) => [name, bytesOf(`${name}\n`)]),
);
const toMake: ReleaseToMake = { ...tagged, rcFormat: 1, node: '24.11.0', files };

export interface PretendGitHub extends GitHub {
  // What the release holds. A test may change it.
  readonly assets: Map<string, Uint8Array>;
  readonly state: {
    commit: string;
    onV3: boolean;
    bad: string[];
    releases: { draft: boolean; prerelease: boolean }[];
    latest: string;
    words: ReleaseWords | undefined;
    // The relay's image that has the tag at the registry, with its digest.
    image: string;
  };
  // What was done to it, in order.
  readonly done: string[];
  // Runs right before or after this is done there. If it throws, that is what the signer gets, so
  // something can be done and be reported as failed.
  at: (
    moment: `${'before' | 'after'} ${'upload' | 'describe' | 'publish'}`,
    change: () => unknown,
  ) => void;
}

const atFirst = (): PretendGitHub['state'] => ({
  commit: tagged.commit,
  onV3: true,
  bad: [],
  releases: [{ draft: true, prerelease: true }],
  latest: 'v2.0.4',
  words: undefined,
  image: `ghcr.io/flux/relay@sha256:${'a'.repeat(64)}`,
});

// A draft at GitHub as the workflow makes it, in memory.
const github = (): PretendGitHub => {
  const assets = new Map([...files, ['manifest.json', makeManifest(toMake)] as const]);
  const state = atFirst();
  const done: string[] = [];
  const changes = new Map<string, () => unknown>();
  const doing = (what: string, change: () => void): void => {
    changes.get(`before ${what}`)?.();
    change();
    done.push(what);
    changes.get(`after ${what}`)?.();
  };
  return {
    assets,
    state,
    done,
    at: (moment, change) => {
      changes.set(moment, change);
    },
    commitOf: () => state.commit,
    isOnV3: () => state.onV3,
    badChecks: () => state.bad,
    releases: () => state.releases,
    latest: () => state.latest,
    notes: () => state.words?.notes ?? '',
    load: () => new Map(assets),
    upload: (_tag, name, bytes, isReplacing) => {
      if (assets.has(name) !== isReplacing)
        throw new BuildError(`${name} is there: ${!isReplacing}`);
      doing('upload', () => {
        assets.set(name, bytes);
      });
    },
    describe: (_tag, words) => {
      doing('describe', () => {
        state.words = words;
      });
    },
    publish: () => {
      doing('publish', () => {
        state.releases = [{ draft: false, prerelease: true }];
      });
    },
  };
};

export const pretend = { bytesOf, tagged, files, toMake, github };
