import type { FluxEvent } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import { createMemoryStorage } from '../client/create-memory-storage.ts';
import { ClientError } from '../client/client-error.ts';
import { logWindow } from './log-window.ts';

// Only the session on screen is held (log-release.ts), and what is not held is read back: from
// the device's cache, or from the box when the cache has nothing to give.

const ev = (session: string, seq: number, type = 'msg.assistant', payload: unknown = {}) => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session,
  type,
  payload: type === 'msg.assistant' ? { text: `${session} ${seq}` } : payload,
});
const log = (session: string, to: number): FluxEvent[] =>
  Array.from({ length: to }, (_, n) => ev(session, n + 1));

const none: FluxEvent[] = [];

// A box that pages as the real one does, 500 events at a time.
const paged = (logs: Record<string, FluxEvent[]>) => ({
  'events.sync': (p: { session: string; since: number }) => {
    const all = logs[p.session] ?? none;
    const events = all.slice(p.since, p.since + 500);
    return { events, complete: p.since + events.length >= all.length };
  },
});

// The pairing is still there; the logs are not to be had.
const broken = () => {
  const storage = createMemoryStorage();
  return {
    ...storage,
    get: (key: string) =>
      key.includes('log:') ? Promise.reject(new Error('blocked')) : storage.get(key),
  };
};
const full = () => {
  const storage = createMemoryStorage();
  return {
    ...storage,
    set: (key: string, value: unknown) =>
      key.includes('log:') ? Promise.reject(new Error('quota')) : storage.set(key, value),
  };
};

test('opening a session lets the one before it go, and it comes back from the cache', async () => {
  const logs = { s1: log('s1', 5000), s2: log('s2', 3) };
  const { store, calls } = await pairedStore([], paged(logs));
  await store.open('s1');
  expect(store.state.logs['s1']?.events).toHaveLength(logWindow.size);
  await store.open('s2');
  expect(Object.keys(store.state.logs)).toEqual(['s2']);
  const before = calls('events.sync').length;
  await store.open('s1');
  expect(Object.keys(store.state.logs)).toEqual(['s1']);
  expect(store.state.logs['s1']?.events).toEqual(logs.s1.slice(-logWindow.size));
  expect(store.state.logs['s1']?.facts.list).toEqual(logs.s1);
  // One question of the box, for what came since, not the log again.
  expect(calls('events.sync').slice(before)).toEqual([{ session: 's1', since: 5000 }]);
  store.stop();
});

test.each([
  ['cached', createMemoryStorage],
  ['cannot be read', broken],
  ['full', full],
])('older events come in with the device storage %s', async (_, storage) => {
  const all = log('s1', 5000);
  const { store } = await pairedStore([], paged({ s1: all }), { storage: storage() });
  await store.open('s1');
  const events = () => store.state.logs['s1']?.events;
  expect(events()).toEqual(all.slice(-logWindow.size));
  const page = await store.older('s1', 3001);
  expect(page.length).toBeGreaterThanOrEqual(1024);
  expect(page).toEqual(all.slice(3000 - page.length, 3000));
  expect(await store.older('s1', 3001, 40)).toEqual(all.slice(0, 3000));
  expect(await store.older('s1', 1)).toEqual([]);
  // What is read back is the screen's to keep: the store holds no more for it.
  expect(events()).toEqual(all.slice(-logWindow.size));
  store.stop();
});

test('with nothing older, or the box away, nothing changes', async () => {
  const storage = broken();
  const { store, relay } = await pairedStore([], paged({ s1: log('s1', 5000) }), { storage });
  expect(await store.older('s1', 3001)).toEqual([]);
  await store.open('s1');
  relay.dropGuests();
  await until(() => store.state.status !== 'connected');
  expect(await store.older('s1', 3001)).toEqual([]);
  expect(store.state.logs['s1']?.events).toHaveLength(logWindow.size);
  store.stop();
});

// The operator sends and moves on at once: the send still reads its own session's comments.
test('a send under way keeps its log until it has its comments', async () => {
  const comment = { commentId: 'c1', ref: { path: 'a.ts', rev: 'working' }, text: 'fix' };
  const logs = { s1: [ev('s1', 1, 'comment.added', comment)], s2: log('s2', 2) };
  const { store, calls } = await pairedStore([], {
    ...paged(logs),
    'agent.send': () => ({ seq: 2 }),
  });
  const sending = store.send('s1', 'go');
  const moved = store.open('s2');
  expect(await sending).toBe(true);
  await moved;
  expect(calls('agent.send')).toEqual([{ session: 's1', text: 'go', commentIds: ['c1'] }]);
  expect(Object.keys(store.state.logs)).toEqual(['s2']);
  store.stop();
});

test('a reply streaming, the thinking and the context reading outlast the log', async () => {
  const logs = { s1: log('s1', 1), s2: log('s2', 1) };
  const { store, relay } = await pairedStore([], paged(logs));
  await store.open('s1');
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 2, text: 'Hel' });
  await until(() => store.state.logs['s1']?.streaming === 'Hel');
  await store.open('s2');
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 2, text: 'lo' });
  await relay.ephemeral({ type: 'agent.context', session: 's1', tokens: 9, model: 'm' });
  await relay.ephemeral({ type: 'agent.thinking', session: 's1', active: true });
  await relay.ephemeral({ type: 'agent.context', session: 's2', tokens: 1, model: 'm' });
  await until(() => store.state.logs['s2']?.context !== null);
  await store.open('s1');
  expect(store.state.logs['s1']).toMatchObject({
    streaming: 'Hello',
    context: { tokens: 9 },
    thinking: { estimatedTokens: null },
  });
  store.stop();
});

test('a session on its first sync is not synced twice when the screen comes back to it', async () => {
  const all = log('s1', 1200);
  const { store, calls } = await pairedStore([], paged({ s1: all, s2: log('s2', 1) }));
  const first = store.open('s1');
  await vi.waitFor(() => {
    expect(calls('events.sync')).not.toHaveLength(0);
  });
  await store.open('s2');
  await Promise.all([store.open('s1'), first]);
  expect(store.state.logs['s1']?.events).toEqual(all);
  expect(calls('events.sync').filter((c) => JSON.stringify(c).includes('"since":0'))).toHaveLength(
    2,
  );
  store.stop();
});

// What happens to it out of sight must not come back as it was.
test('a session let go still hears its reply land, its turn end and its files change', async () => {
  const logs = { s1: log('s1', 1), s2: log('s2', 1) };
  const { store, relay } = await pairedStore([], paged(logs));
  await store.open('s1');
  await relay.ephemeral({ type: 'agent.thinking', session: 's1', active: true });
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 2, text: '' });
  await relay.ephemeral({ type: 'vcs.changed', session: 's1', kind: 'commit' });
  await until(() => store.state.logs['s1']?.changes === 1);
  await store.open('s2');
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 2, text: 'Hel' });
  await relay.ephemeral({ type: 'agent.thinking', session: 's1', active: true });
  logs.s1.push(ev('s1', 2), ev('s1', 3, 'session.state', { state: 'idle' }));
  for (const event of logs.s1.slice(1)) void relay.emit(event);
  await relay.ephemeral({ type: 'vcs.changed', session: 's1', kind: 'commit' });
  await relay.ephemeral({ type: 'agent.context', session: 's2', tokens: 1, model: 'm' });
  await until(() => store.state.logs['s2']?.context !== null);
  // With the box away no sync puts it right.
  relay.dropGuests();
  await until(() => store.state.status !== 'connected');
  await store.open('s1');
  expect(store.state.logs['s1']).toMatchObject({ streaming: '', thinking: null, changes: 2 });
  store.stop();
});

// A box that fails once asked for what comes after `at`.
const failing = (all: FluxEvent[], at: number) => ({
  'events.sync': ({ since }: { since: number }) => {
    if (since >= at) throw new ClientError('internal', 'no more');
    return { events: all.slice(since, since + 500), complete: false };
  },
});

test('what came before a sync failed is shown, and kept', async () => {
  const all = log('s1', 1200);
  const { store } = await pairedStore([], failing(all, 1000));
  await store.open('s1');
  expect(store.state.error?.message).toContain('no more');
  expect(store.state.logs['s1']?.events).toEqual(all.slice(0, 1000));
  store.stop();
});
