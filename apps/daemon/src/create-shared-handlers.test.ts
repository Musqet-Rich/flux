import { mkdir, mkdtemp, realpath, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import type { Peer } from './create-device-channels.ts';
import { createSettingsStore } from './create-settings-store.ts';
import { createSharedHandlers } from './create-shared-handlers.ts';
import type { HandlerContext } from './handler-context.ts';
import { openDatabase } from './open-database.ts';
import { createSharedWriters } from './shared/create-shared-writers.ts';

// `shared.*` over the real settings store and writers (ADR 0063 § 9): the root is the setting at
// each call, so a change moves it with no restart, and Recent names the writing session.

const peer = {} as unknown as Peer;

const setup = async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'flux-shared-h-')));
  const first = join(base, 'one');
  const db = openDatabase(':memory:');
  const settings = createSettingsStore({ db, reposDir: '/r', sharedFolder: first });
  const sharedWriters = createSharedWriters({
    db,
    root: () => settings.get().sharedFolder,
    worktree: (session) => new Map<string, string>().get(session),
  });
  const summaries = [{ session: 's1', title: 'Build the report' }];
  const ctx = {
    settings,
    sharedWriters,
    sessions: { list: () => summaries },
  } as unknown as HandlerContext;
  return { base, first, settings, sharedWriters, handlers: createSharedHandlers(ctx) };
};

test('a file a session wrote shows that session in Recent, newest first', async () => {
  const { first, sharedWriters, handlers } = await setup();
  // As in use: the Write is seen before it runs, before anything has made the root.
  for (const [session, path] of [
    ['s1', 'report.md'],
    ['gone', 'old.txt'],
  ] as const) {
    sharedWriters.observe({
      seq: 1,
      ts: '2026-12-20T10:00:00.000Z',
      session,
      type: 'tool.start',
      payload: { toolId: 't', name: 'Write', input: { file_path: join(first, path) }, summary: '' },
    });
  }
  await writeFile(join(first, 'old.txt'), 'x');
  await writeFile(join(first, 'report.md'), '# R');
  const later = new Date('2099-01-01T00:00:00.000Z');
  await utimes(join(first, 'report.md'), later, later);
  const recent = await handlers['shared.recent']({}, peer);
  expect(recent.root).toBe(first);
  expect(recent.files.map((f) => [f.path, f.writer])).toEqual([
    ['report.md', { session: 's1', title: 'Build the report' }],
    ['old.txt', { session: 'gone' }],
  ]);
  expect(await handlers['shared.read']({ path: 'report.md' }, peer)).toMatchObject({
    content: '# R',
    mime: 'text/markdown',
  });
});

test('changing the setting moves the root at once', async () => {
  const { base, first, settings, handlers } = await setup();
  await mkdir(first, { recursive: true });
  await writeFile(join(first, 'a.md'), 'a');
  expect((await handlers['shared.list']({ path: '' }, peer)).entries).toHaveLength(1);
  const second = join(base, 'two');
  settings.set({ sharedFolder: second });
  const listed = await handlers['shared.list']({ path: '' }, peer);
  expect(listed).toEqual({ root: second, entries: [] });
  await expect(handlers['shared.read']({ path: 'a.md' }, peer)).rejects.toMatchObject({
    code: 'not_found',
  });
  await expect(handlers['shared.read']({ path: '../one/a.md' }, peer)).rejects.toMatchObject({
    code: 'bad_params',
  });
});
