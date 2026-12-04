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

const mountTree = async (hierarchy: boolean) => {
  const box = await pairedStore([], {
    'sessions.setParent': () => ({ adopted: [], unassigned: [] }),
    'sessions.list': () => fleet({ parent: 'g' }),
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
