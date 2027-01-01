import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { NoAnswer } from './no-answer.ts';
import { requiredChecks } from './required-checks.ts';

const repo = 'Musqet-Rich/flux';

export interface ReleaseState {
  readonly draft: boolean;
  readonly prerelease: boolean;
}

export interface ReleaseWords {
  readonly title: string;
  readonly notes: string;
}

// What the signer asks of GitHub and does there.
export interface GitHub {
  // The commit that a tag is at now.
  readonly commitOf: (tag: string) => string;
  readonly isOnV3: (commit: string) => boolean;
  // The checks that are missing, still run or have failed.
  readonly badChecks: (commit: string) => string[];
  // All releases of a tag. There can be more than one draft.
  readonly releases: (tag: string) => ReleaseState[];
  // The tag of the one that GitHub calls the latest.
  readonly latest: () => string;
  // The text of its release, also while that is a draft.
  readonly notes: (tag: string) => string;
  // The files of the release as they are there now, by name.
  readonly load: (tag: string) => ReadonlyMap<string, Uint8Array>;
  // `isReplacing` takes away the file that is there under this name before the new one is sent.
  readonly upload: (tag: string, name: string, bytes: Uint8Array, isReplacing: boolean) => void;
  // Gives the draft these words, whatever it had.
  readonly describe: (tag: string, words: ReleaseWords) => void;
  readonly publish: (tag: string) => void;
}

// What `@tsv` wrote: a line for each, with tabs between.
const rowsOf = (text: string): string[][] =>
  text
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t'));

// From the name of each check and how it ended, which is empty while it runs.
const badAmong = (text: string): string[] => {
  const all = rowsOf(text).map(([name = '', ended = '']) => ({ name, ended }));
  const passed = new Set(all.filter(({ ended }) => ended === 'success').map(({ name }) => name));
  const failed = all.filter(({ ended }) => !['success', 'skipped', 'neutral'].includes(ended));
  return [
    ...new Set([
      ...requiredChecks.filter((name) => !passed.has(name)),
      ...failed.map(({ name }) => name),
    ]),
  ];
};

// How long a call may take, in milliseconds. Without an end a call that hangs would leave only
// Ctrl-C, and after publishing that would mean no look at what is out.
interface Limits {
  readonly short: number;
  // For what moves files.
  readonly long: number;
}

interface Calls {
  readonly api: (path: string, ...more: readonly string[]) => string;
  readonly release: (what: string, tag: string, ...more: readonly string[]) => string;
}

// `work` is a folder of our own: gh asks git where it stands, and would run commands from the
// settings of a repository that it finds there. For the same reason each call names the repository.
const callsFrom = (work: string, { short, long }: Limits): Calls => {
  const gh = (timeout: number, ...args: readonly string[]): string => {
    const { error, status, stdout } = spawnSync('gh', args, {
      cwd: work,
      encoding: 'utf8',
      maxBuffer: 2 ** 26,
      stdio: ['ignore', 'pipe', 'inherit'],
      timeout,
      killSignal: 'SIGKILL',
    });
    if (error !== undefined && 'code' in error && error.code === 'ETIMEDOUT') {
      throw new NoAnswer(`gh ${args[0]} gave no answer within ${timeout / 1000} seconds.`);
    }
    if (error !== undefined) throw new NoAnswer('gh could not be started. Is it installed?');
    if (status !== 0) throw new NoAnswer(`gh ${args[0]} did not work.`);
    return stdout.trimEnd();
  };
  return {
    api: (path, ...more) =>
      gh(short, 'api', '--hostname', 'github.com', `repos/${repo}/${path}`, ...more),
    release: (what, tag, ...more) =>
      gh(
        what === 'edit' ? short : long,
        'release',
        what,
        tag,
        '--repo',
        `github.com/${repo}`,
        ...more,
      ),
  };
};

const filesIn = (folder: string): ReadonlyMap<string, Uint8Array> =>
  new Map(
    readdirSync(folder).map((name) => [name, new Uint8Array(readFileSync(join(folder, name)))]),
  );

// What the signer does to a release.
const changesBy = (
  work: string,
  release: Calls['release'],
): Pick<GitHub, 'upload' | 'describe' | 'publish'> => ({
  upload: (tag, name, bytes, isReplacing) => {
    const file = join(mkdtempSync(join(work, 'upload-')), name);
    writeFileSync(file, bytes);
    release('upload', tag, file, ...(isReplacing ? ['--clobber'] : []));
  },
  // Without a word of `--draft`: if somebody has published it by now, that would take it back.
  describe: (tag, { title, notes }) => {
    release('edit', tag, '--verify-tag', '--title', title, '--notes', notes);
  },
  publish: (tag) => {
    release('edit', tag, '--draft=false', '--prerelease', '--latest=false', '--verify-tag');
  },
});

const usual: Limits = { short: 60_000, long: 600_000 };

// GitHub through the operator's own `gh`. What it loads and uploads goes through the folder `work`,
// which is empty at first.
export const connectGitHub = (work: string, limits = usual): GitHub => {
  const { api, release } = callsFrom(work, limits);
  return {
    commitOf: (tag) => api(`commits/tags/${tag}`, '--jq', '.sha'),
    isOnV3: (commit) =>
      ['identical', 'ahead'].includes(api(`compare/${commit}...v3`, '--jq', '.status')),
    badChecks: (commit) =>
      badAmong(
        api(
          `commits/${commit}/check-runs?per_page=100`,
          '--paginate',
          '--jq',
          '.check_runs[] | [.name, .conclusion] | @tsv',
        ),
      ),
    releases: (tag) =>
      rowsOf(
        api(
          'releases?per_page=100',
          '--paginate',
          '--jq',
          `.[] | select(.tag_name == "${tag}") | [.draft, .prerelease] | @tsv`,
        ),
      ).map(([draft, prerelease]) => ({
        draft: draft === 'true',
        prerelease: prerelease === 'true',
      })),
    latest: () => api('releases/latest', '--jq', '.tag_name'),
    // Whoever edits them in a browser changes the ends of the lines too.
    // GitHub gives a draft in the list only.
    notes: (tag) =>
      api(
        'releases?per_page=100',
        '--paginate',
        '--jq',
        `.[] | select(.tag_name == "${tag}") | .body`,
      ).replaceAll('\r\n', '\n'),
    load: (tag) => {
      const folder = mkdtempSync(join(work, 'loaded-'));
      release('download', tag, '--dir', folder);
      return filesIn(folder);
    },
    ...changesBy(work, release),
  };
};
