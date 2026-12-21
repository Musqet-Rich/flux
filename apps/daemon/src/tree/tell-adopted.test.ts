import { expect, test, vi } from 'vitest';

import { createReplySpawns } from '../create-reply-spawns.ts';
import { createSessionStore } from '../create-session-store.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { createTreeHandlers } from '../create-tree-handlers.ts';
import type { HandlerContext } from '../handler-context.ts';
import { openDatabase } from '../open-database.ts';
import { openStores } from '../open-stores.ts';
import { sessionLifecycle } from '../session-lifecycle.ts';

// #226: a running session spawned with ADR 0049's reply-is-status line and then placed under a
// live manager is told at once, by the tree call or unarchive that placed it, once.

// A directory that exists, for unarchive's check; nothing is written to it.
const worktree = import.meta.dirname;
const row = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', worktree };

const peer = {} as never;

const setup = () => {
  const db = openDatabase(':memory:');
  const stores = openStores(db, '/r', '/nonexistent/attachments');
  const sessions = createSessionStore({ db, lastSeq: stores.log.lastSeq });
  const add = (session: string, extra: object = {}) =>
    sessions.create({ ...row, harness: 'claude', session, ...extra });
  // `fm` is a Lead, so a Builder may be placed under it (ADR 0063 § 1).
  add('top', { manager: true, chain: true });
  add('fm', { manager: true, chain: true, parent: 'top' });
  add('w');
  add('v');
  const spawns = createReplySpawns();
  const sent: { session: string; text: string }[] = [];
  const ctx = {
    chainGate: true,
    env: { dataDir: '/data' },
    sessions,
    log: stores.log,
    context: stores.context,
    held: stores.held,
    closeSupervisor: () => Promise.resolve(),
    replyLapsed: () => spawns.lapsed(sessions),
    supervisor: (record: SessionRecord) => ({
      send: (text: string) => {
        sent.push({ session: record.session, text });
        return Promise.resolve();
      },
    }),
  } as unknown as HandlerContext;
  const handlers = createTreeHandlers(ctx);
  // A control: a fresh session spawned flat and placed now. Its note lands after any queued
  // before it, so a test that waits for it has seen every note the earlier calls sent.
  const control = async (): Promise<void> => {
    add('ctl');
    spawns.spawned(sessions, 'ctl');
    await handlers['sessions.setParent']({ session: 'ctl', parent: 'fm' }, peer);
    await vi.waitFor(() => {
      expect(sent.at(-1)?.session).toBe('ctl');
    });
  };
  return { ctx, sessions, spawns, sent, handlers, control };
};

test('a running flat session placed under a manager is told the line no longer holds', async () => {
  const { sessions, spawns, sent, handlers, control } = setup();
  spawns.spawned(sessions, 'w');
  await handlers['sessions.setParent']({ session: 'w', parent: 'fm' }, peer);
  await vi.waitFor(() => {
    expect(sent.map((s) => s.session)).toEqual(['w']);
  });
  const text = sent.map((s) => s.text).join('');
  expect(text).toMatch(/^Flux: you have been placed under a manager\./u);
  expect(text).toContain('That no longer applies');
  // A child does not ring the phone while its manager runs, so the note withdraws flux_push too.
  expect(text).toContain(
    'nor does deciding when the phone rings: while your manager is running it decides, so do not call flux_push.',
  );
  expect(text).toContain('You report to manager session fm.');
  // Its role card (role-card.ts) leads the tree's lines, with the manual's path.
  expect(text).toContain('Your role: Builder');
  expect(text).toContain('End every turn with one flux_report');
  expect(text).toContain('The Flux manual has the detail: /data/manual.md');
  expect(text).toContain('This message needs no reply and no report of its own.');
  // Moved again, it is not told twice; a session with no running agent recorded is never told.
  await handlers['sessions.setParent']({ session: 'w', parent: null }, peer);
  await handlers['sessions.setParent']({ session: 'v', parent: 'fm' }, peer);
  await handlers['sessions.setParent']({ session: 'w', parent: 'fm' }, peer);
  await control();
  expect(sent.map((s) => s.session)).toEqual(['w', 'ctl']);
});

test('a session whose agent exited, or that is archived, is not told', async () => {
  const { sessions, spawns, sent, handlers, control } = setup();
  const exited = spawns.spawned(sessions, 'w');
  exited();
  spawns.spawned(sessions, 'v');
  sessions.setArchived('v', true);
  await handlers['sessions.setParent']({ session: 'w', parent: 'fm' }, peer);
  sessions.setParent('v', 'fm');
  await control();
  expect(sent.map((s) => s.session)).toEqual(['ctl']);
});

test('a manager unarchived is a live parent again: its running children are told', async () => {
  const { ctx, sessions, spawns, sent } = setup();
  sessions.setParent('w', 'fm');
  sessions.setArchived('fm', true);
  // Spawned while its parent was archived, so with the line.
  spawns.spawned(sessions, 'w');
  await sessionLifecycle.unarchive(ctx, 'fm');
  await vi.waitFor(() => {
    expect(sent.map((s) => s.session)).toEqual(['w']);
  });
});

test('a session spawned again after it was placed is not told: its prompt has the lines', async () => {
  const { sessions, spawns, sent, handlers, control } = setup();
  spawns.spawned(sessions, 'w');
  sessions.setParent('w', 'fm');
  spawns.spawned(sessions, 'w');
  await handlers['sessions.setParent']({ session: 'v', parent: 'fm' }, peer);
  await control();
  expect(sent.map((s) => s.session)).toEqual(['ctl']);
});
