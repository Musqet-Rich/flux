import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import { h } from 'vue';

import { pairedStore } from '../../test/paired-store.ts';
import type { TreeSession } from '../tree/tree-types.ts';
import SessionTree from './SessionTree.vue';

// The session tree (ADR 0042 § 17) drawn from the store's sessions: Home first, the tree nested
// by role, the rest under Unassigned, the header and foot, and the device's view (folds, unread).

const s = (session: string, at: number, extra: Partial<TreeSession> = {}): TreeSession => ({
  session,
  title: `T ${session}`,
  repo: '/r',
  branch: 'b',
  harness: 'claude',
  state: 'idle',
  lastSeq: 5,
  createdAt: `2026-01-0${String(at)}T00:00:00Z`,
  updatedAt: 't',
  ...extra,
});

// A field marshal, a general under it with a captain, and one flat session.
const fleet = (captain: Partial<TreeSession> = {}): TreeSession[] => [
  s('m', 1, { chain: true, lastStatus: 'campaign on track' }),
  s('g', 2, { chain: true, parent: 'm', state: 'running' }),
  s('c', 3, { parent: 'g', ...captain }),
  s('f', 4),
];

const mountTree = async (sessions: TreeSession[], active: string | null = null) => {
  const box = await pairedStore();
  box.store.state.sessions = sessions;
  const wrapper = mount(SessionTree, {
    props: { store: box.store, active, attentionCapable: true },
    slots: { 'row-extra': ({ session }: { session: TreeSession }) => h('i', session.session) },
  });
  return { box, wrapper };
};

type Wrapper = Awaited<ReturnType<typeof mountTree>>['wrapper'];

const names = (wrapper: Wrapper): string[] =>
  wrapper.findAll('button.open').map((b) => b.attributes('aria-label') ?? '');

const row = (wrapper: Wrapper, session: string) =>
  wrapper.find(`[data-session="${session}"]`).element.closest('li');

test('draws Home first, the tree by role and depth, and the rest under Unassigned', async () => {
  const { box, wrapper } = await mountTree(fleet(), 'g');
  expect(names(wrapper)).toEqual(['Home: T m', 'T g', 'T c', 'T f']);
  expect(wrapper.find('.heading').text()).toBe('Unassigned');
  const depths = wrapper.findAll('li.row').map((li) => li.attributes('style'));
  expect(depths).toEqual(['--depth: 0;', '--depth: 1;', '--depth: 2;', '--depth: 0;']);
  const icons = wrapper.findAll('li.row').map((li) => li.find('.head [data-icon]').exists());
  expect(icons).toEqual([true, true, true, false]);
  expect(wrapper.find('li.row.active [data-session]').attributes('data-session')).toBe('g');
  expect(wrapper.findAll('.chip').map((c) => c.text())).toEqual([
    'idle',
    'running',
    'idle',
    'idle',
  ]);
  expect(wrapper.find('.line').text()).toBe('campaign on track');
  expect(wrapper.findAll('.head i').map((i) => i.text())).toEqual(['m', 'g', 'c', 'f']);
  wrapper.unmount();
  box.store.stop();
});

test('a row, New session, and Archived each tell the host', async () => {
  const { box, wrapper } = await mountTree(fleet());
  await wrapper.find('[data-session="c"]').trigger('click');
  await wrapper.find('button.new').trigger('click');
  await wrapper.find('button.archived').trigger('click');
  expect(wrapper.emitted('select')).toEqual([['c']]);
  expect(wrapper.emitted('create')).toEqual([[]]);
  expect(wrapper.emitted('archived')).toEqual([[]]);
  wrapper.unmount();
  box.store.stop();
});

test('with no chain manager the tree is simply the session list', async () => {
  const { box, wrapper } = await mountTree([s('b', 2), s('a', 1, { archived: true }), s('c', 3)]);
  expect(names(wrapper)).toEqual(['T b', 'T c']);
  expect(wrapper.find('.heading').exists()).toBe(false);
  expect(wrapper.find('button.caret').exists()).toBe(false);
  wrapper.unmount();
  box.store.stop();
});

test('folding a general hides its captain and counts what is beneath', async () => {
  const { box, wrapper } = await mountTree(fleet({ state: 'running' }));
  const caret = wrapper.find('button.caret');
  expect(caret.attributes('aria-expanded')).toBe('true');
  await caret.trigger('click');
  expect(names(wrapper)).toEqual(['Home: T m', 'T g', 'T f']);
  expect(wrapper.find('button.caret').attributes('aria-expanded')).toBe('false');
  expect(row(wrapper, 'g')?.querySelector('.line')?.textContent).toBe('1 running');
  await wrapper.find('button.caret').trigger('click');
  expect(names(wrapper)).toContain('T c');
  wrapper.unmount();
  box.store.stop();
});

test('a branch holding a "needs you" stays open and its caret cannot fold it', async () => {
  const { box, wrapper } = await mountTree(fleet({ attention: 'needs_you' }));
  await wrapper.find('button.caret').trigger('click');
  expect(names(wrapper)).toContain('T c');
  const caret = wrapper.find('button.caret');
  expect(caret.attributes('disabled')).toBeDefined();
  expect(caret.attributes('title')).toBe('Open: something beneath needs you');
  expect(row(wrapper, 'c')?.querySelector('.chip')?.textContent).toBe('needs you');
  wrapper.unmount();
  box.store.stop();
});

test('Release names a held or paused session; Resume all on a manager names none', async () => {
  const { box, wrapper } = await mountTree([
    s('m', 1, { chain: true, attention: 'paused_since_restart' }),
    s('g', 2, { chain: true, parent: 'm' }),
    s('c', 3, { parent: 'g', attention: 'held' }),
    s('f', 4, { attention: 'paused' }),
  ]);
  expect(wrapper.findAll('button.act').map((b) => b.text())).toEqual([
    'Resume all',
    'Release',
    'Release',
  ]);
  await Promise.all(wrapper.findAll('button.act').map(async (b) => b.trigger('click')));
  expect(wrapper.emitted('release')).toEqual([[null], ['c'], ['f']]);
  wrapper.unmount();
  box.store.stop();
});

test('counts unread behind the operator, never on the open session, up to the unread seq', async () => {
  const { box, wrapper } = await mountTree(fleet(), 'c');
  expect(wrapper.find('.unread').exists()).toBe(false);
  box.store.state.sessions = [
    ...fleet({ lastSeq: 9 }).slice(0, 3),
    s('f', 4, { lastSeq: 12, unreadSeq: 8 }),
  ];
  await flushPromises();
  expect(wrapper.findAll('.unread').map((u) => u.text())).toEqual(['3']);
  expect(row(wrapper, 'f')?.querySelector('.unread')?.getAttribute('aria-label')).toBe('3 new');
  wrapper.unmount();
  box.store.stop();
});
