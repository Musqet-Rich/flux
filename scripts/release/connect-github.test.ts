import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { connectGitHub, type GitHub } from './connect-github.ts';
import { NoAnswer } from './no-answer.ts';
import { requiredChecks } from './required-checks.ts';

// The calls of `gh`, with a stand-in for it: it notes where it stands and what it is given, and
// answers with the file `answer`. A download puts the folder `assets` where it is told to.

let folder = '';
const at = (name: string): string => join(folder, name);

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'flux3-gh-')));
  await Promise.all(['bin', 'work', 'assets'].map((name) => mkdir(at(name))));
  await writeFile(
    at('bin/gh'),
    `#!/bin/sh
echo "$PWD|$*" >> '${at('calls')}'
[ -f '${at('fails')}' ] && exit 1
[ -f '${at('hangs')}' ] && exec sleep 30
[ "$2" = upload ] && cp "$6" '${at('uploaded')}'
if [ "$2" = download ]; then
  while [ "$1" != --dir ]; do shift; done
  cp '${at('assets')}'/* "$2"
fi
cat '${at('answer')}'
`,
  );
  await chmod(at('bin/gh'), 0o755);
  await writeFile(at('answer'), '');
  vi.stubEnv('PATH', `${at('bin')}:/usr/bin:/bin`);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(folder, { recursive: true });
});

const answers = (text: string): Promise<void> => writeFile(at('answer'), text);
const calls = async (): Promise<string[]> =>
  (await readFile(at('calls'), 'utf8')).trimEnd().split('\n');

const tag = 'v3.0.0-rc.1';
const commit = 'c0ffee'.padEnd(40, '0');

// Word for word, as a wrong word there would still get an answer.
const api = 'api --hostname github.com repos/Musqet-Rich/flux';
const repo = '--repo github.com/Musqet-Rich/flux';
const marks = '--draft=false --prerelease --latest=false --verify-tag';

test.each<[string, (github: GitHub) => unknown, string]>([
  ['commitOf', (github) => github.commitOf(tag), `${api}/commits/tags/${tag} --jq .sha`],
  ['isOnV3', (github) => github.isOnV3(commit), `${api}/compare/${commit}...v3 --jq .status`],
  [
    'badChecks',
    (github) => github.badChecks(commit),
    `${api}/commits/${commit}/check-runs?per_page=100 --paginate --jq .check_runs[] | [.name, .conclusion] | @tsv`,
  ],
  [
    'releases',
    (github) => github.releases(tag),
    `${api}/releases?per_page=100 --paginate --jq .[] | select(.tag_name == "${tag}") | [.draft, .prerelease] | @tsv`,
  ],
  ['latest', (github) => github.latest(), `${api}/releases/latest --jq .tag_name`],
  [
    'notes',
    (github) => github.notes(tag),
    `${api}/releases?per_page=100 --paginate --jq .[] | select(.tag_name == "${tag}") | .body`,
  ],
  ['load', (github) => github.load(tag), `release download ${tag} ${repo} --dir WORK/loaded-X`],
  [
    'upload',
    (github) => {
      github.upload(tag, 'manifest.json.sig', new Uint8Array(), false);
    },
    `release upload ${tag} ${repo} WORK/upload-X/manifest.json.sig`,
  ],
  [
    'upload in the place of another',
    (github) => {
      github.upload(tag, 'manifest.json.sig', new Uint8Array(), true);
    },
    `release upload ${tag} ${repo} WORK/upload-X/manifest.json.sig --clobber`,
  ],
  [
    'describe',
    (github) => {
      github.describe(tag, { title: 'The title', notes: 'The notes' });
    },
    `release edit ${tag} ${repo} --verify-tag --title The title --notes The notes`,
  ],
  [
    'publish',
    (github) => {
      github.publish(tag);
    },
    `release edit ${tag} ${repo} ${marks}`,
  ],
])('%s is asked in these words, from a folder that is no checkout', async (_, ask, words) => {
  await writeFile(at('assets/fluxd.mjs'), 'x');
  ask(connectGitHub(at('work')));
  const said = await calls();
  expect(
    said.map((one) => one.replaceAll(at('work'), 'WORK').replace(/(loaded|upload)-\w{6}/u, '$1-X')),
  ).toEqual([`WORK|${words}`]);
});

test('what is uploaded has the bytes that were given', async () => {
  const bytes = Uint8Array.of(0, 255, 10);
  connectGitHub(at('work')).upload(tag, 'manifest.json.sig', bytes, false);
  expect(new Uint8Array(await readFile(at('uploaded')))).toEqual(bytes);
});

test('a call that takes too long is ended, and the time is named', async () => {
  await writeFile(at('hangs'), '');
  const github = connectGitHub(at('work'), { short: 50, long: 80 });
  expect(() => github.commitOf(tag)).toThrow('gh api gave no answer within 0.05 seconds');
  expect(() => github.load(tag)).toThrow('gh release gave no answer within 0.08 seconds');
  expect(() => github.commitOf(tag)).toThrow(NoAnswer);
});

test('a computer without gh is said', () => {
  vi.stubEnv('PATH', '/nowhere');
  expect(() => connectGitHub(at('work')).latest()).toThrow('gh could not be started');
});

test.each([
  ['identical', true],
  ['ahead', true],
  ['behind', false],
  ['diverged', false],
])('a commit is on v3 if v3 is at it or ahead of it: %s', async (status, isOn) => {
  await answers(`${status}\n`);
  expect(connectGitHub(at('work')).isOnV3(commit)).toBe(isOn);
});

const check = (name: string, ended: string): string => `${name}\t${ended}`;
const [first] = requiredChecks;
const green = requiredChecks.map((name) => check(name, 'success'));

test.each<[string, string[], string[]]>([
  ['all are green', green, []],
  ['one was left out on purpose', [...green, check('more', 'skipped')], []],
  // As for a commit of a PR: its push ran them, and the PR left them out.
  [
    'each was left out beside a green one',
    [...requiredChecks.map((name) => check(name, 'skipped')), ...green],
    [],
  ],
  ['one failed', [...green, check('more', 'failure')], ['more']],
  ['one was cancelled', [...green, check('more', 'cancelled')], ['more']],
  ['one still runs', [...green, check('more', '')], ['more']],
  ['none has begun', [], [...requiredChecks]],
  ['one is missing', green.slice(1), requiredChecks.slice(0, 1)],
  [
    'one that is needed was only skipped',
    [...green.slice(1), check(first, 'skipped')],
    requiredChecks.slice(0, 1),
  ],
])('the checks of a commit: %s', async (_, lines, bad) => {
  await answers(lines.join('\n'));
  expect(connectGitHub(at('work')).badChecks(commit)).toEqual(bad);
});

test('the checks that are needed are jobs of ci.yml', async () => {
  const text = await readFile(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');
  expect(requiredChecks.length).toBeGreaterThan(2);
  for (const name of requiredChecks) expect(text).toContain(`\n    name: ${name}\n`);
});

test('the releases of a tag, with drafts', async () => {
  await answers('true\ttrue\nfalse\tfalse\n');
  expect(connectGitHub(at('work')).releases(tag)).toEqual([
    { draft: true, prerelease: true },
    { draft: false, prerelease: false },
  ]);
  await answers('');
  expect(connectGitHub(at('work')).releases(tag)).toEqual([]);
});

test('the notes come with the ends of lines that the signer writes', async () => {
  await answers('One.\r\n\r\nTwo.\n');
  expect(connectGitHub(at('work')).notes(tag)).toBe('One.\n\nTwo.');
});

test('each load gets the bytes that are there then', async () => {
  const github = connectGitHub(at('work'));
  await writeFile(at('assets/fluxd.mjs'), Uint8Array.of(0, 255));
  expect(github.load(tag)).toEqual(new Map([['fluxd.mjs', Uint8Array.of(0, 255)]]));
  await rm(at('assets/fluxd.mjs'));
  await writeFile(at('assets/other.mjs'), 'x');
  expect([...github.load(tag).keys()]).toEqual(['other.mjs']);
});

test('a call that fails is said, and never taken for an answer', async () => {
  await answers(`${commit}\n`);
  await writeFile(at('fails'), '');
  expect(() => connectGitHub(at('work')).commitOf(tag)).toThrow('gh api did not work');
  expect(() => connectGitHub(at('work')).commitOf(tag)).toThrow(NoAnswer);
});
