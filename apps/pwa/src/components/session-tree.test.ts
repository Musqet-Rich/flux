import { flushPromises, mount } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import { h } from 'vue';

import { pairedStore } from '../../test/paired-store.ts';
import { twoDaemons } from '../../test/two-daemons.ts';
import { until } from '../../test/until.ts';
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

// A Director, a Lead under it with a Builder, and one flat session.
const fleet = (builder: Partial<TreeSession> = {}): TreeSession[] => [
  s('m', 1, { chain: true, lastStatus: 'work on track' }),
  s('g', 2, { chain: true, parent: 'm', state: 'running' }),
  s('c', 3, { parent: 'g', ...builder }),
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
  wrapper.findAll('button.open').map((b) => b.find('.title').text());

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
  // Each tier row names its role; the flat row `f` names none.
  expect(wrapper.findAll('li.row .tier').map((t) => t.text())).toEqual([
    'Director',
    'Lead',
    'Builder',
  ]);
  expect(row(wrapper, 'f')?.querySelector('.tier')).toBeNull();
  expect(wrapper.find('li.row.active [data-session]').attributes('data-session')).toBe('g');
  expect(wrapper.findAll('.chip').map((c) => c.text())).toEqual([
    'idle',
    'running',
    'idle',
    'idle',
  ]);
  expect(wrapper.find('.line').text()).toBe('work on track');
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

test('folding a Lead hides its Builder and counts what is beneath', async () => {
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

test('a "needs you" holds its branch open, and a tap then drops the fold for good', async () => {
  const { box, wrapper } = await mountTree(fleet());
  await wrapper.find('button.caret').trigger('click');
  expect(names(wrapper)).not.toContain('T c');
  box.store.state.sessions = fleet({ attention: 'needs_you' });
  await flushPromises();
  expect(names(wrapper)).toContain('T c');
  const caret = wrapper.find('button.caret');
  expect(caret.attributes('aria-disabled')).toBe('true');
  expect(caret.attributes('disabled')).toBeUndefined();
  expect(caret.attributes('aria-label')).toBe('T g is kept open: something beneath needs you');
  expect(row(wrapper, 'c')?.querySelector('.chip')?.textContent).toBe('needs you');
  await caret.trigger('click');
  box.store.state.sessions = fleet();
  await flushPromises();
  expect(names(wrapper)).toContain('T c');
  expect(wrapper.find('button.caret').attributes('aria-expanded')).toBe('true');
  wrapper.unmount();
  box.store.stop();
});

test('a Lead with nothing beneath has no caret', async () => {
  const { box, wrapper } = await mountTree(fleet().slice(0, 2));
  expect(names(wrapper)).toEqual(['Home: T m', 'T g']);
  expect(wrapper.find('button.caret').exists()).toBe(false);
  wrapper.unmount();
  box.store.stop();
});

test('a row is named by its content, chip and unread count included', async () => {
  const { box, wrapper } = await mountTree([s('a', 1, { attention: 'needs_you' })]);
  box.store.state.sessions = [s('a', 1, { attention: 'needs_you', lastSeq: 8 })];
  await flushPromises();
  const button = wrapper.find('button.open');
  expect(button.attributes('aria-label')).toBeUndefined();
  expect(button.text()).toContain('T a');
  expect(button.text()).toContain('3 new');
  expect(button.text()).toContain('needs you');
  wrapper.unmount();
  box.store.stop();
});

test('past 99 the unread count shows 99+, the exact count still in its name', async () => {
  const { box, wrapper } = await mountTree([s('a', 1)]);
  box.store.state.sessions = [s('a', 1, { lastSeq: 572 })];
  await flushPromises();
  const unread = wrapper.get('.unread');
  expect(unread.get('[aria-hidden="true"]').text()).toBe('99+');
  expect(unread.findAll('.visually-hidden').map((v) => v.text())).toEqual(['567', 'new']);
  wrapper.unmount();
  box.store.stop();
});

test("the header leads with the host's slot, and New session is a named + button", async () => {
  const box = await pairedStore();
  const wrapper = mount(SessionTree, {
    props: { store: box.store, active: null },
    slots: { lead: () => h('b', { class: 'lead' }, 'lead') },
  });
  const top = wrapper.get('header.top');
  expect(top.element.firstElementChild?.className).toBe('lead');
  const add = top.get('button.new');
  expect(add.text()).toBe('');
  expect(add.attributes('aria-label')).toBe('New session');
  expect(add.attributes('title')).toBe('New session');
  expect(add.classes()).toContain('icon-only');
  wrapper.unmount();
  // Without a lead (the phone's drawer) the header starts with the picker's place.
  const bare = mount(SessionTree, { props: { store: box.store, active: null } });
  expect(bare.get('header.top').element.firstElementChild?.classList.contains('new')).toBe(true);
  bare.unmount();
  box.store.stop();
});

test('a session that leaves the list takes its fold and its seen seq with it', async () => {
  const { box, wrapper } = await mountTree(fleet());
  await wrapper.find('button.caret').trigger('click');
  box.store.state.sessions = [s('m', 1, { chain: true })];
  await flushPromises();
  box.store.state.sessions = fleet({ lastSeq: 9 });
  await flushPromises();
  expect(names(wrapper)).toEqual(['Home: T m', 'T g', 'T c', 'T f']);
  expect(wrapper.find('.unread').exists()).toBe(false);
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
  expect(wrapper.findAll('.unread').map((u) => u.text())).toEqual(['3 new']);
  expect(row(wrapper, 'f')?.querySelector('.unread')?.textContent).toBe('3 new');
  wrapper.unmount();
  box.store.stop();
});

test("a switch to another daemon and back keeps the first daemon's unread counts and folds", async () => {
  const list = fleet();
  const { work, hobby, make } = await twoDaemons.setup(list);
  const store = make();
  await store.pair('https://relay.example', work.link);
  expect(store.state.sessions).toHaveLength(4);
  const wrapper = mount(SessionTree, { props: { store, active: null } });
  await wrapper.find('button.caret').trigger('click');
  list[3] = { ...s('f', 4), lastSeq: 9 };
  await store.pair('https://relay.example', hobby.link);
  await until(() => store.state.daemon === 'hobby');
  expect(names(wrapper)).toEqual(['First']);
  await store.switchDaemon(work.id);
  await until(() => store.state.sessions.some((x) => x.lastSeq === 9));
  expect(names(wrapper)).toEqual(['Home: T m', 'T g', 'T f']);
  expect(wrapper.findAll('.unread').map((u) => u.text())).toEqual(['4 new']);
  wrapper.unmount();
  store.stop();
});

// ADR 0058 § 6: a Builder idle on a background PR wait shows the PR it waits on.
test("a row waiting on a PR names the PR in its chip, and its folded Lead's counts", async () => {
  const { box, wrapper } = await mountTree(fleet({ attention: 'waiting_on_pr', prWait: 268 }));
  const chip = row(wrapper, 'c')?.querySelector('.chip');
  expect(chip?.textContent).toBe('waiting on PR #268');
  expect(chip?.classList.contains('waiting_on_pr')).toBe(true);
  await wrapper.find('button.caret').trigger('click');
  expect(wrapper.find('[data-session="g"]').text()).toContain('1 waiting on PR');
  wrapper.unmount();
  box.store.stop();
});

// ADR 0063 slice 2: a long tree scrolls its rows alone, the header and foot kept in reach.
const many = (count: number): TreeSession[] =>
  Array.from({ length: count }, (_, i) => s(`s${String(i)}`, 1));

test('the rows scroll between the header and the foot, which stay outside the scroller', async () => {
  const { box, wrapper } = await mountTree(many(60));
  const list = wrapper.get('.list');
  expect(list.findAll('li.row')).toHaveLength(60);
  expect(list.find('header').exists()).toBe(false);
  expect(list.find('footer').exists()).toBe(false);
  const parts = [...wrapper.get('nav').element.children].map((el) => el.className);
  expect(parts).toEqual(['top', 'list', 'foot']);
  wrapper.unmount();
  box.store.stop();
});

test('shown, the open row scrolls into view, and again when the open session changes', async () => {
  // happy-dom's scrollIntoView is a no-op; the spy's contexts say which row was scrolled to.
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
  const { box, wrapper } = await mountTree(many(60), 's59');
  await flushPromises();
  expect(scroll).not.toHaveBeenCalled();
  await wrapper.setProps({ shown: true });
  await flushPromises();
  const scrolled = (): (string | undefined)[] =>
    scroll.mock.contexts.map((el) => (el as HTMLElement).dataset['session']);
  expect(scrolled()).toEqual(['s59']);
  expect(scroll).toHaveBeenLastCalledWith({ block: 'nearest' });
  await wrapper.setProps({ active: 's30' });
  await flushPromises();
  expect(scrolled()).toEqual(['s59', 's30']);
  await wrapper.setProps({ shown: false });
  await wrapper.setProps({ active: 's1' });
  await flushPromises();
  expect(scrolled()).toEqual(['s59', 's30']);
  await wrapper.setProps({ active: null, shown: true });
  await flushPromises();
  expect(scrolled()).toEqual(['s59', 's30']);
  scroll.mockRestore();
  wrapper.unmount();
  box.store.stop();
});

test('shown before the rows arrive (a launch onto a session), the row scrolls in once drawn', async () => {
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
  const { box, wrapper } = await mountTree([], 's59');
  await wrapper.setProps({ shown: true });
  await flushPromises();
  expect(scroll).not.toHaveBeenCalled();
  box.store.state.sessions = many(60);
  await flushPromises();
  expect(scroll.mock.contexts).toEqual([wrapper.get('[data-session="s59"]').element]);
  // A later list update leaves the operator's own scrolling alone.
  box.store.state.sessions = [...many(60), s('t', 2)];
  await flushPromises();
  expect(scroll).toHaveBeenCalledTimes(1);
  scroll.mockRestore();
  wrapper.unmount();
  box.store.stop();
});

test('a fold opening on the open row later scrolls nothing; showing the tree again does', async () => {
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
  const { box, wrapper } = await mountTree(fleet(), 'c');
  await wrapper.setProps({ shown: true });
  await flushPromises();
  expect(scroll).toHaveBeenCalledTimes(1);
  await wrapper.find('button.caret').trigger('click');
  await flushPromises();
  expect(wrapper.find('[data-session="c"]').exists()).toBe(false);
  await wrapper.find('button.caret').trigger('click');
  await flushPromises();
  expect(scroll).toHaveBeenCalledTimes(1);
  await wrapper.setProps({ shown: false });
  await wrapper.setProps({ shown: true });
  await flushPromises();
  expect(scroll).toHaveBeenCalledTimes(2);
  scroll.mockRestore();
  wrapper.unmount();
  box.store.stop();
});
