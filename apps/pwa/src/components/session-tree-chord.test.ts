import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import type { PairedStore } from '../../test/paired-store.ts';
import { pairedStore } from '../../test/paired-store.ts';
import type { TreeSession } from '../tree/tree-types.ts';
import { escapeStack } from './escape-stack.ts';
import SessionTree from './SessionTree.vue';

// The switch chord walks the tree's rows top to bottom (ADR 0042 § 17), not creation order:
// Home, its branch, then Unassigned, a folded general's captains skipped, wrapping at the ends.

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

// Created first, the flat session would lead the tabs; in the tree it comes last.
const fleet = (): TreeSession[] => [
  s('f', 1),
  s('m', 2, { chain: true }),
  s('g', 3, { chain: true, parent: 'm' }),
  s('c', 4, { parent: 'g' }),
];

const mountTree = async (active: string | null, hearsChord = true) => {
  const box = await pairedStore();
  box.store.state.sessions = fleet();
  return mountOn(box, active, hearsChord);
};

const mountOn = (box: PairedStore, active: string | null, hearsChord = true) => {
  const wrapper = mount(SessionTree, { props: { store: box.store, active, hearsChord } });
  const done = (): void => {
    wrapper.unmount();
    box.store.stop();
  };
  return { box, wrapper, done };
};

const press = (key: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key,
    ctrlKey: true,
    altKey: true,
    cancelable: true,
  });
  window.dispatchEvent(event);
  return event;
};

test('the chord steps along the tree, wrapping at the ends', async () => {
  const { wrapper, done } = await mountTree('c');
  expect(press('ArrowRight').defaultPrevented).toBe(true);
  await wrapper.setProps({ active: 'f' });
  press('ArrowRight');
  await wrapper.setProps({ active: 'm' });
  press('ArrowLeft');
  expect(wrapper.emitted('select')).toEqual([['f'], ['m'], ['f']]);
  done();
});

test('from no session → lands on Home and ← on the last row', async () => {
  const { wrapper, done } = await mountTree(null);
  press('ArrowRight');
  press('ArrowLeft');
  expect(wrapper.emitted('select')).toEqual([['m'], ['f']]);
  done();
});

test("a folded general's captains are skipped", async () => {
  const { wrapper, done } = await mountTree('g');
  await wrapper.get('button.caret').trigger('click');
  press('ArrowRight');
  expect(wrapper.emitted('select')).toEqual([['f']]);
  done();
});

test('an open session hidden in a folded branch steps from its general', async () => {
  const { wrapper, done } = await mountTree('c');
  await wrapper.get('button.caret').trigger('click');
  press('ArrowRight');
  press('ArrowLeft');
  expect(wrapper.emitted('select')).toEqual([['f'], ['m']]);
  done();
});

test("a fold made in one host's tree holds in the other's", async () => {
  const { box, wrapper, done } = await mountTree('m', false);
  const other = mountOn(box, 'm');
  await wrapper.get('button.caret').trigger('click');
  await other.wrapper.vm.$nextTick();
  expect(other.wrapper.find('[data-session="c"]').exists()).toBe(false);
  press('ArrowRight');
  press('ArrowRight');
  expect(other.wrapper.emitted('select')).toEqual([['g'], ['g']]);
  other.wrapper.unmount();
  done();
});

test('from an archived session → lands on Home, not after its live parent', async () => {
  const box = await pairedStore();
  box.store.state.sessions = [...fleet(), s('x', 5, { parent: 'g', archived: true })];
  const { wrapper, done } = mountOn(box, 'x');
  press('ArrowRight');
  expect(wrapper.emitted('select')).toEqual([['m']]);
  done();
});

test('a daemon no longer paired takes its folds with it', async () => {
  const { box, wrapper, done } = await mountTree('m');
  await wrapper.get('button.caret').trigger('click');
  const daemons = box.store.state.daemons;
  box.store.state.daemons = [];
  await wrapper.vm.$nextTick();
  box.store.state.daemons = daemons;
  await wrapper.vm.$nextTick();
  expect(wrapper.find('[data-session="c"]').exists()).toBe(true);
  done();
});

const closer = (): void => {};

test('a hidden tree, or one under something open on top, leaves the chord alone', async () => {
  const { wrapper, done } = await mountTree('m', false);
  expect(press('ArrowRight').defaultPrevented).toBe(false);
  await wrapper.setProps({ hearsChord: true });
  escapeStack.register(closer);
  expect(press('ArrowRight').defaultPrevented).toBe(false);
  escapeStack.unregister(closer);
  expect(wrapper.emitted('select')).toBeUndefined();
  done();
});
