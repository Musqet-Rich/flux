import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { releaseFiles } from '../../apps/fluxd/src/release/release-files.ts';

// What release.yml may do, read as text. A wrong word there shows only once a tag is pushed.

const text = readFileSync(join(import.meta.dirname, '../../.github/workflows/release.yml'), 'utf8')
  .split('\n')
  .filter((line) => !/^\s*#/u.test(line))
  .join('\n');

const all = (pattern: RegExp): string[] => Array.from(text.matchAll(pattern), ([found]) => found);

// The text of each job, by its name.
const jobs = new Map(
  text
    .slice(text.indexOf('\njobs:\n') + 7)
    .split(/^(?= {2}\w+:$)/mu)
    .map((job): [string, string] => [/\w+/u.exec(job)?.[0] ?? '', job]),
);

const draft = jobs.get('draft') ?? '';
const image = jobs.get('image') ?? '';

test('only the tag of a candidate of V3 starts it', () => {
  expect(/^on:\n(?: .*\n)+/mu.exec(text)?.[0]).toBe("on:\n  push:\n    tags: ['v3.*-rc.*']\n");
});

test('each job has the one right it needs', () => {
  expect(text).toContain('\npermissions: {}\n');
  expect([...jobs.keys()]).toEqual(['build', 'draft', 'image']);
  const rights = [...jobs.values()].map((job) => /permissions:\n((?: {6}.*\n)+)/u.exec(job)?.[1]);
  expect(rights).toEqual([
    '      contents: read\n',
    '      contents: write\n',
    '      packages: write\n',
  ]);
});

test('the job that may write runs nothing from npm or from the checkout', () => {
  expect(draft).not.toMatch(/checkout|corepack|pnpm|npm|node /u);
});

// What it was handed can hold settings of git that run a command, and gh asks git where it stands.
test('that job never stands in the folder it was handed, and says to gh which repository', () => {
  expect(draft).not.toMatch(/\bcd\b|pushd|working-directory|\bgit /u);
  const calls = Array.from(draft.matchAll(/\bgh .*/gu), ([call]) => call);
  expect(calls).toHaveLength(2);
  for (const call of calls) expect(call).toMatch(/--repo "\$GH_REPO"|"repos\/\$GH_REPO\//u);
  expect(draft.indexOf('ls -A release')).toBeLessThan(draft.indexOf('gh release create'));
});

// They are written out there, as that job has nothing of ours. A new file of a release goes in too.
test('it takes, shows and publishes just the files that a release has, and the manifest', () => {
  const names = [...releaseFiles.made, 'manifest.json'].toSorted();
  const paths = names.map((name) => `release/${name}`).join(' ');
  expect(draft).toContain(`!= "${names.join(' ')}" ]`);
  expect(draft).toContain(`sha256sum ${paths}\n`);
  expect(draft).toMatch(new RegExp(`--notes .*\\\\\n +${paths}\n`, 'u'));
});

test('what it makes is a draft of a candidate, and never the latest', () => {
  expect(all(/gh release .*/gu)).toEqual([
    'gh release create "$GITHUB_REF_NAME" --repo "$GH_REPO" --draft --prerelease --latest=false --verify-tag \\',
  ]);
});

// It is handed on finished, so the job that may push builds nothing and starts nothing.
test('the job that pushes the image does only that, once, under the version alone', () => {
  expect(image).not.toMatch(/checkout|corepack|pnpm|npm|node |docker (?:run|build) /u);
  expect(image).toContain('needs: [build, draft]\n');
  expect(all(/docker push .*/gu)).toEqual(['docker push "$image"']);
  expect(image).toContain('docker push "$image"');
  expect(all(/image=.*/gu)).toEqual([
    'image="$IMAGE:${GITHUB_REF_NAME#v}"',
    'image="$IMAGE:${GITHUB_REF_NAME#v}"',
  ]);
  expect(all(/IMAGE: .*/gu)).toEqual(['IMAGE: ghcr.io/musqet-rich/flux-relay-v3']);
  expect(text).not.toMatch(/:latest|--push/u);
});

test('the image is one alone, for the machine that it is compared for', () => {
  expect(all(/build:image .*/gu)).toEqual([
    'build:image --tag "$image" --platform linux/amd64 --provenance=false',
  ]);
});

test('every action is pinned to a full commit, and nothing comes from a cache', () => {
  const used = all(/uses: .*/gu);
  expect(used).toHaveLength(6);
  for (const one of used)
    expect(one).toMatch(/^uses: actions\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/u);
  expect(all(/.*cache.*/gu)).toEqual(['          package-manager-cache: false']);
});

test('no value of GitHub is written into a command', () => {
  for (const line of all(/.*\$\{\{.*/gu)) expect(line).toMatch(/^ +(?:group|path|GH_\w+): /u);
});
