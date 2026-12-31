import { expect, test } from 'vitest';

import type { StandInReleases } from '../../test/stand-in-releases.ts';
import { standInReleases } from '../../test/stand-in-releases.ts';
import { listVersions } from './list-versions.ts';
import { updateLimits } from './update-limits.ts';

const { signal } = new AbortController();

const versionsOf = async (
  { source }: StandInReleases,
  about: Partial<typeof updateLimits> = {},
): Promise<string[] | undefined> => {
  const listed = await listVersions(source, { ...updateLimits, ...about }, signal);
  return listed?.map(({ text }) => text);
};

const withTags = async (tags: readonly string[]): Promise<StandInReleases> => {
  const github = await standInReleases();
  for (const tag of tags) github.put(tag, {});
  return github;
};

test('the newest is first by version, whatever the order of the list', async () => {
  const github = await withTags([
    'v3.0.0-rc.10',
    'v3.0.0',
    'v3.0.0-rc.9',
    'v3.0.1',
    'v3.0.0-rc.2',
    'v3.0.0-rc.11',
  ]);
  expect(await versionsOf(github)).toEqual([
    '3.0.1',
    '3.0.0',
    '3.0.0-rc.11',
    '3.0.0-rc.10',
    '3.0.0-rc.9',
    '3.0.0-rc.2',
  ]);
});

test('leaves out what is no version of V3, and what is there twice', async () => {
  const github = await withTags([
    'v2.0.3',
    'v2.9.0',
    '3.0.0',
    'vv3.0.0',
    'v3.0.0-dev.0',
    'v3.0.0-beta.1',
    'v3.0',
    'v3.0.0/../../x',
    'v3.0.0-rc.1',
    'v3.0.0-rc.1',
  ]);
  expect(await versionsOf(github)).toEqual(['3.0.0-rc.1']);
});

test('asks for page after page, until one is not full', async () => {
  const github = await withTags(['v3.0.4', 'v3.0.3', 'v3.0.2', 'v3.0.1', 'v3.0.0']);
  expect(await versionsOf(github, { perPage: 2 })).toHaveLength(5);
  expect(github.asked).toEqual([1, 2, 3].map((page) => `/list?per_page=2&page=${String(page)}`));
});

test('asks for no more pages than is allowed', async () => {
  const github = await withTags(['v3.0.4', 'v3.0.3', 'v3.0.2', 'v3.0.1', 'v3.0.0']);
  // The last one that was put in is the first of the list.
  expect(await versionsOf(github, { perPage: 1, pages: 2 })).toEqual(['3.0.1', '3.0.0']);
  expect(github.asked).toHaveLength(2);
});

test('gives nothing for a page with more in it than was asked for', async () => {
  const github = await withTags([]);
  const entries = ['v3.0.0', 'v3.0.1', 'v3.0.2'].map((tag) => ({ tag_name: tag }));
  github.answer('/list', (answer) => answer.end(JSON.stringify(entries)));
  expect(await versionsOf(github, { perPage: 3, pages: 1 })).toHaveLength(3);
  expect(await versionsOf(github, { perPage: 2 })).toBeUndefined();
});

test('gives nothing if a later page cannot be had', async () => {
  const github = await withTags([]);
  const codes = [200, 500].values();
  github.answer('/list', (answer) => {
    answer.writeHead(Number(codes.next().value)).end('[{"tag_name":"v3.0.0"}]');
  });
  expect(await versionsOf(github, { perPage: 1 })).toBeUndefined();
});

test.each(['', 'no JSON', '{"tag_name":"v3.0.0"}', '"v3.0.0"', 'null', '[{"tag_name":"v3.0.0"}'])(
  'gives nothing for a list that is none: %s',
  async (body) => {
    const github = await withTags([]);
    github.answer('/list', (answer) => answer.end(body));
    expect(await versionsOf(github)).toBeUndefined();
  },
);

test('passes over an entry that is none', async () => {
  const github = await withTags([]);
  const entries = [null, 3, 'v3.0.2', [], {}, { tag_name: 3 }, { tag_name: 'v3.0.1' }];
  github.answer('/list', (answer) => answer.end(JSON.stringify(entries)));
  expect(await versionsOf(github)).toEqual(['3.0.1']);
});

test('gives nothing for a page that is too large', async () => {
  const github = await withTags(['v3.0.0']);
  expect(await versionsOf(github, { page: 10 })).toBeUndefined();
});
