import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import type { Store } from '../store/create-store.ts';
import type { TreeSession } from '../tree/tree-types.ts';
import SessionTree from './SessionTree.vue';

// The tree rows' menus (ADR 0042 § 17): only while the box takes the tree calls, only on rows
// that may move, and a pick re-parents with `sessions.setParent`, the list read again after.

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

// A field marshal, a general with a captain, an orphaned general and a flat session.
const fleet = (flat: Partial<TreeSession> = {}): TreeSession[] => [
  s('m', 1, { chain: true }),
  s('g', 2, { chain: true, parent: 'm' }),
  s('c', 3, { parent: 'g' }),
  s('o', 4, { chain: true, parent: 'gone' }),
  s('f', 5, flat),
];

// What the box lists after the re-parent: `f` under the general, by default.
// `meanwhile` runs as the box takes the call, for an operator who moves on while it is in flight.
const mountTree = async (
  hierarchy: boolean,
  after: TreeSession[] = fleet({ parent: 'g' }),
  meanwhile = (): void => undefined,
) => {
  const box = await pairedStore([], {
    'sessions.setParent': () => {
      meanwhile();
      return { adopted: [], unassigned: [] };
    },
    'sessions.list': () => after,
  });
  box.store.state.sessions = fleet();
  box.store.state.hierarchy = hierarchy;
  const wrapper = mount(SessionTree, {
    props: { store: box.store, active: null },
    attachTo: document.body,
  });
  await flushPromises();
  return { box, wrapper };
};

type Wrapper = Awaited<ReturnType<typeof mountTree>>['wrapper'];

const menus = (wrapper: Wrapper): string[] =>
  wrapper.findAll('button[aria-haspopup="menu"]').map((b) => b.attributes('aria-label') ?? '');

const reportTo = async (wrapper: Wrapper, title: string): Promise<string[]> => {
  await wrapper.get(`button[aria-label="Menu for ${title}"]`).trigger('click');
  await wrapper.get('[role="menuitem"]').trigger('click');
  return wrapper.findAll('[role="menuitem"]').map((b) => b.text());
};

const parentOf = (store: Store, session: string): string | undefined =>
  store.state.sessions.find((x) => x.session === session)?.parent;

test('without the tree calls no row has a menu', async () => {
  const { box, wrapper } = await mountTree(false);
  expect(menus(wrapper)).toEqual([]);
  wrapper.unmount();
  box.store.stop();
});

test('with them, the rows that may move have one', async () => {
  const { box, wrapper } = await mountTree(true);
  expect(menus(wrapper)).toEqual(['Menu for T c', 'Menu for T o', 'Menu for T f']);
  wrapper.unmount();
  box.store.stop();
});

test('an orphaned general is adopted by the field marshal alone', async () => {
  const { box, wrapper } = await mountTree(true);
  expect(await reportTo(wrapper, 'T o')).toEqual(['T m']);
  wrapper.unmount();
  box.store.stop();
});

test('Report to… re-parents the session and reads the list again', async () => {
  const { box, wrapper } = await mountTree(true);
  expect(await reportTo(wrapper, 'T f')).toEqual(['T m', 'T g', 'T o']);
  await wrapper.get('[data-parent="g"]').trigger('click');
  await until(() => parentOf(box.store, 'f') === 'g');
  expect(box.calls('sessions.setParent')).toEqual([{ session: 'f', parent: 'g' }]);
  wrapper.unmount();
  box.store.stop();
});

// The orphan adopted by the field marshal: a general under it, with nowhere else to go.
const adopted = (): TreeSession[] => [
  ...fleet().slice(0, 3),
  s('o', 4, { chain: true, parent: 'm' }),
  s('f', 5),
];

test('a pick that takes the menu away leaves the focus on the row, moved into the tree', async () => {
  const { box, wrapper } = await mountTree(true, adopted());
  await reportTo(wrapper, 'T o');
  await wrapper.get('[data-parent="m"]').trigger('click');
  await until(() => parentOf(box.store, 'o') === 'm');
  await flushPromises();
  expect(document.activeElement).toBe(wrapper.get('[data-session="o"]').element);
  expect(menus(wrapper)).toEqual(['Menu for T c', 'Menu for T f']);
  wrapper.unmount();
  box.store.stop();
});

test('a pick into a folded general leaves the focus on the general', async () => {
  const { box, wrapper } = await mountTree(true);
  await wrapper.get('button[aria-label="Fold T g"]').trigger('click');
  await reportTo(wrapper, 'T f');
  await wrapper.get('[data-parent="g"]').trigger('click');
  await until(() => parentOf(box.store, 'f') === 'g');
  await flushPromises();
  expect(wrapper.find('[data-session="f"]').exists()).toBe(false);
  expect(document.activeElement).toBe(wrapper.get('[data-session="g"]').element);
  wrapper.unmount();
  box.store.stop();
});

const focusHome = (): void => {
  document.querySelector<HTMLElement>('[data-session="m"]')?.focus();
};

test('a pick leaves the focus where the operator put it while the call was in flight', async () => {
  const { box, wrapper } = await mountTree(true, adopted(), focusHome);
  await reportTo(wrapper, 'T o');
  await wrapper.get('[data-parent="m"]').trigger('click');
  await until(() => parentOf(box.store, 'o') === 'm');
  await flushPromises();
  expect(document.activeElement).toBe(wrapper.get('[data-session="m"]').element);
  wrapper.unmount();
  box.store.stop();
});

// A plain 0025 manager (`manager`, no `chain`): its row says what the move makes it.
test('a plain manager is offered Make a general under…, the field marshal alone', async () => {
  const { box, wrapper } = await mountTree(true);
  box.store.state.sessions = fleet({ manager: true });
  await flushPromises();
  await wrapper.get('button[aria-label="Menu for T f"]').trigger('click');
  expect(wrapper.get('[role="menuitem"]').text()).toBe('Make a general under…');
  await wrapper.get('[role="menuitem"]').trigger('click');
  expect(wrapper.findAll('[role="menuitem"]').map((b) => b.text())).toEqual(['T m']);
  wrapper.unmount();
  box.store.stop();
});

test('a captain may be unassigned; what a new general could not adopt says so', async () => {
  const { box, wrapper } = await mountTree(true, fleet());
  await wrapper.get('button[aria-label="Menu for T c"]').trigger('click');
  const items = wrapper.findAll('[role="menuitem"]');
  expect(items.map((b) => b.text())).toEqual(['Report to…', 'Unassign']);
  await items[1]?.trigger('click');
  await until(() => box.calls('sessions.setParent').length === 1);
  expect(box.calls('sessions.setParent')).toEqual([{ session: 'c', parent: null }]);
  box.store.state.leftUnassigned = { f: 'g' };
  await flushPromises();
  expect(wrapper.get('[data-session="f"] .hint').text()).toBe('not adopted by T g');
  wrapper.unmount();
  box.store.stop();
});

// The field marshal goes down and the orphan is archived: nowhere is left to go.
const gone: Record<string, Partial<TreeSession>> = { m: { down: true }, o: { archived: true } };

test('picking with nothing left to pick goes back to the menu', async () => {
  const { box, wrapper } = await mountTree(true, fleet());
  expect(await reportTo(wrapper, 'T c')).toEqual(['T m', 'T o']);
  box.store.state.sessions = fleet().map((x) => Object.assign(x, gone[x.session]));
  await flushPromises();
  expect(wrapper.findAll('[role="menuitem"]').map((b) => b.text())).toEqual(['Unassign']);
  expect(document.activeElement?.textContent?.trim()).toBe('Unassign');
  wrapper.unmount();
  box.store.stop();
});
