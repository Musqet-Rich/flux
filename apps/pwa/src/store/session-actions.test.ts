import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import { ClientError } from '../client/client-error.ts';

// The lifecycle actions refresh the list, since `archived` and `worktreeExists` are the box's;
// a `dirty` refusal comes back as an outcome for the confirm, any other failure as an error.

const listed: SessionSummary = {
  session: 's1',
  title: 'First',
  repo: '/repos/r',
  branch: 'flux/one',
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  archived: true,
  worktreeExists: true,
};

test('archive and reopen refresh the session list; clear does not', async () => {
  const { store, calls } = await pairedStore([], {
    'sessions.clear': () => ({}),
    'sessions.archive': () => ({}),
    'sessions.unarchive': () => ({}),
    'sessions.list': () => [listed],
  });
  expect(await store.clearSession('s1')).toBe(true);
  expect(calls('sessions.list')).toEqual([]);
  expect(await store.archiveSession('s1')).toBe(true);
  await until(() => store.state.sessions[0]?.archived === true);
  expect(await store.unarchiveSession('s1')).toBe(true);
  expect(calls('sessions.list')).toHaveLength(2);
  store.stop();
});

test('restart sends only what changed and refreshes the list, which carries the new spec', async () => {
  const { store, calls } = await pairedStore([], {
    'sessions.restart': () => ({}),
    'sessions.list': () => [{ ...listed, archived: false, model: 'sonnet' }],
  });
  expect(await store.restartSession('s1', { model: 'sonnet', effort: null })).toBe(true);
  expect(calls('sessions.restart')).toEqual([{ session: 's1', model: 'sonnet', effort: null }]);
  await until(() => store.state.sessions[0]?.model === 'sonnet');
  expect(await store.restartSession('s1', {})).toBe(true);
  expect(calls('sessions.restart')[1]).toEqual({ session: 's1' });
  expect(calls('sessions.list')).toHaveLength(2);
  store.stop();
});

const options = { removeWorktree: true, deleteBranch: false, discard: false };

// A box that refuses every delete with `code`.
const refusing = (code: string) =>
  pairedStore([], {
    'sessions.archive': () => {
      throw new ClientError(code, 'why');
    },
    'sessions.list': () => [],
  });

test('a dirty refusal is the outcome, not an error', async () => {
  const { store, calls } = await refusing('dirty');
  expect(await store.deleteSession('s1', options)).toEqual({ ok: false, dirty: 'why' });
  expect(store.state.error).toBeNull();
  expect(calls('sessions.list')).toEqual([]);
  store.stop();
});

test('any other refusal lands in state.error', async () => {
  const { store, calls } = await refusing('git_error');
  expect(await store.deleteSession('s1', options)).toEqual({ ok: false, dirty: null });
  expect(store.state.error).toEqual({ message: 'why', kind: 'action' });
  expect(calls('sessions.list')).toEqual([]);
  store.stop();
});

test('a delete that went through refreshes the list and clears a standing action error', async () => {
  const { store, calls } = await pairedStore([], {
    'sessions.clear': () => {
      throw new ClientError('internal', 'earlier');
    },
    'sessions.archive': () => ({}),
    'sessions.list': () => [],
  });
  expect(await store.clearSession('s1')).toBe(false);
  expect(store.state.error).toEqual({ message: 'earlier', kind: 'action' });
  expect(await store.deleteSession('s1', { ...options, discard: true })).toEqual({ ok: true });
  expect(store.state.error).toBeNull();
  expect(calls('sessions.archive')).toEqual([{ session: 's1', ...options, discard: true }]);
  await until(() => store.state.sessions.length === 0);
  store.stop();
});

test('rename sends the title and leaves the list to the session.renamed event', async () => {
  const { store, calls } = await pairedStore([], {
    'sessions.rename': () => ({}),
    'sessions.list': () => [listed],
  });
  expect(await store.renameSession('s1', 'Second')).toBe(true);
  expect(calls('sessions.rename')).toEqual([{ session: 's1', title: 'Second' }]);
  expect(calls('sessions.list')).toEqual([]);
  store.stop();
});

// A plain manager made a general (ADR 0042 § 1): what it could not adopt is kept for the hint.
const changes: Record<string, { adopted: string[]; unassigned: string[] }> = {
  p: { adopted: ['a'], unassigned: ['b', 'c'] },
  q: { adopted: ['c'], unassigned: [] },
};
const changeOf = (session: string) => changes[session] ?? { adopted: [], unassigned: [] };
test('setParent keeps the sessions the new general left Unassigned, and reads the list', async () => {
  const { store, calls } = await pairedStore([], {
    'sessions.setParent': (p) => changeOf(p.session),
    'sessions.list': () => [listed],
  });
  store.state.leftUnassigned = { a: 'old' };
  expect(await store.setParent('p', 'm')).toBe(true);
  expect(store.state.leftUnassigned).toEqual({ b: 'p', c: 'p' });
  expect(calls('sessions.list')).toHaveLength(1);
  // A later move of `b`, and `c` adopted elsewhere, take their hints away.
  await store.setParent('b', null);
  await store.setParent('q', 'm');
  expect(store.state.leftUnassigned).toEqual({});
  store.stop();
});

// The place under the tabs follows the worktree: the box logs `session.head` when HEAD moved,
// and the summary takes it as its `head`, as it takes a rename, with no list refresh; the
// created branch stays what it was.
test("a session.head event puts the summary's head on the new branch", async () => {
  const { store, relay, event, calls } = await pairedStore();
  await store.open('s1');
  await relay.emit(event(1, 'session.head', { head: 'feat/moved' }));
  await until(() => store.state.sessions[0]?.head === 'feat/moved');
  expect(store.state.sessions[0]?.branch).toBe('flux/one');
  expect(calls('sessions.list')).toEqual([]);
  store.stop();
});

// The Preview URL (ADR 0044) is set like a title: the call, then `session.preview` puts it on the
// summary (a null takes it off), with no list refresh.
test('setPreview sends the URL and the session.preview event sets and clears the summary', async () => {
  const url = 'https://box.tail1234.ts.net:5173';
  const { store, relay, event, calls } = await pairedStore([], {
    'sessions.setPreview': () => ({}),
  });
  expect(await store.setPreview('s1', url)).toBe(true);
  expect(calls('sessions.setPreview')).toEqual([{ session: 's1', url }]);
  await relay.emit(event(1, 'session.preview', { url }));
  await until(() => store.state.sessions[0]?.previewUrl === url);
  await relay.emit(event(2, 'session.preview', { url: null }));
  await until(() => store.state.sessions[0]?.lastSeq === 2);
  expect(store.state.sessions[0]).not.toHaveProperty('previewUrl');
  expect(calls('sessions.list')).toEqual([]);
  store.stop();
});
