import type { SessionSummary } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import ArchivedSessions from './ArchivedSessions.vue';

const s = (session: string, extra: Partial<SessionSummary>): SessionSummary => ({
  session,
  title: `T ${session}`,
  repo: '/r',
  branch: `b/${session}`,
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...extra,
});

const settled = async (wrapper: ReturnType<typeof mount>): Promise<void> => {
  await until(() => Reflect.get(wrapper.vm, 'busy') === false);
  await flushPromises();
};

const setup = async () => {
  const box = await pairedStore([], {
    'sessions.unarchive': () => ({}),
    'sessions.archive': () => ({}),
    'sessions.list': () => [s('a', { archived: false })],
  });
  box.store.state.sessions = [
    s('a', { archived: false }),
    s('b', { archived: true, worktreeExists: true, updatedAt: '2026-01-02T00:00:00Z' }),
    s('c', { archived: true, worktreeExists: false }),
  ];
  const wrapper = mount(ArchivedSessions, { props: { store: box.store } });
  return { ...box, wrapper };
};

test('lists archived sessions folded away; each can be reopened, its worktree there or not', async () => {
  const { wrapper, calls, store } = await setup();
  expect(wrapper.find('summary').text()).toBe('Archived (2)');
  const rows = wrapper.findAll('.row');
  expect(rows.map((r) => r.find('.title').text())).toEqual(['T b', 'T c']);
  const reopen = rows.map((r) => r.findAll('button')[0]);
  expect(reopen[0]?.attributes('disabled')).toBeUndefined();
  expect(reopen[1]?.attributes('disabled')).toBeUndefined();
  expect(reopen[1]?.attributes('title')).toMatch(/re-creates it from the branch/u);
  expect(rows[1]?.classes()).toContain('gone');
  await reopen[0]?.trigger('click');
  await until(() => calls('sessions.unarchive').length === 1);
  expect(calls('sessions.unarchive')).toEqual([{ session: 'b' }]);
  await until(() => calls('sessions.list').length === 1);
  await settled(wrapper);
  expect(wrapper.emitted('reopened')).toEqual([['b']]);
  store.stop();
});

test('delete from the list goes through the same confirm', async () => {
  const { wrapper, calls, store } = await setup();
  await wrapper.findAll('.row')[1]?.findAll('button')[1]?.trigger('click');
  expect(wrapper.findAll('form.confirm')).toHaveLength(1);
  // Only "Delete branch": from the archive the worktree always goes.
  expect(wrapper.find('form.confirm').text()).not.toContain('Remove worktree');
  expect(wrapper.findAll('form.confirm input[type=checkbox]')).toHaveLength(1);
  await wrapper.find('form.confirm').trigger('submit');
  await until(() => calls('sessions.archive').length === 1);
  expect(calls('sessions.archive')).toEqual([
    { session: 'c', removeWorktree: true, deleteBranch: false, discard: false },
  ]);
  await until(() => calls('sessions.list').length === 1);
  await settled(wrapper);
  expect(wrapper.find('form.confirm').exists()).toBe(false);
  store.stop();
});

test('nothing archived, nothing shown', async () => {
  const box = await pairedStore([]);
  const wrapper = mount(ArchivedSessions, { props: { store: box.store } });
  expect(wrapper.find('details').exists()).toBe(false);
  box.store.stop();
});

// ADR 0063 slice 3: a deleted session has nothing left to do with it; one whose worktree went by
// hand can still be deleted, so it stays.
test('a deleted session is neither listed nor counted; one with its worktree gone still is', async () => {
  const box = await pairedStore([]);
  box.store.state.sessions = [
    s('a', { archived: true, worktreeExists: true }),
    s('d', { archived: true, worktreeExists: false, deleted: true }),
    s('g', { archived: true, worktreeExists: false }),
  ];
  const wrapper = mount(ArchivedSessions, { props: { store: box.store } });
  const rows = wrapper.findAll('.row');
  expect(wrapper.find('summary').text()).toBe(`Archived (${String(rows.length)})`);
  expect(rows.map((r) => r.find('.title').text())).toEqual(['T a', 'T g']);
  box.store.state.sessions = [s('d', { archived: true, worktreeExists: false, deleted: true })];
  await flushPromises();
  expect(wrapper.find('details').exists()).toBe(false);
  box.store.stop();
});
