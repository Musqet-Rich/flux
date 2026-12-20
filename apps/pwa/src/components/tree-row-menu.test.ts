import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import type { TreeSession } from '../tree/tree-types.ts';
import { escapeStack } from './escape-stack.ts';
import TreeRowMenu from './TreeRowMenu.vue';

// A tree row's menu (ADR 0042 § 17), from the keyboard: it opens on its first item, the arrow
// keys walk the items, and Escape and a pick give the button the focus back.

const s = (session: string, extra: Partial<TreeSession> = {}): TreeSession => ({
  session,
  title: `T ${session}`,
  repo: '/r',
  branch: 'b',
  harness: 'claude',
  state: 'idle',
  lastSeq: 1,
  updatedAt: 't',
  ...extra,
});

const mountMenu = async () => {
  const box = await pairedStore([], {
    'sessions.setParent': () => ({ adopted: [], unassigned: [] }),
  });
  const flat = s('f');
  // Under the tiers (ADR 0063 § 1) a flat session goes under a Lead only: `g` or `h`.
  box.store.state.sessions = [
    s('m', { chain: true }),
    s('g', { chain: true, parent: 'm' }),
    s('h', { chain: true, parent: 'm' }),
    flat,
  ];
  box.store.state.hierarchy = true;
  const wrapper = mount(TreeRowMenu, {
    props: { store: box.store, session: flat },
    attachTo: document.body,
  });
  const trigger = wrapper.get('button[aria-haspopup="menu"]');
  const done = (): void => {
    wrapper.unmount();
    box.store.stop();
  };
  return { box, wrapper, trigger, done };
};

type Wrapper = Awaited<ReturnType<typeof mountMenu>>['wrapper'];

const escape = 'Escape';

const focused = (): string | null => document.activeElement?.textContent ?? null;

const key = async (wrapper: Wrapper, name: string): Promise<string | null> => {
  await wrapper.get('[role="menu"]').trigger('keydown', { key: name });
  return focused();
};

const reportTo = async (wrapper: Wrapper): Promise<void> => {
  await wrapper.get('button[aria-haspopup="menu"]').trigger('click');
  await wrapper.get('[role="menuitem"]').trigger('click');
  await flushPromises();
};

test('opens with the focus on Report to…, which lists the managers', async () => {
  const { wrapper, trigger, done } = await mountMenu();
  expect(trigger.attributes('aria-label')).toBe('Menu for T f');
  expect(trigger.attributes('aria-expanded')).toBe('false');
  await trigger.trigger('click');
  await flushPromises();
  expect(trigger.attributes('aria-expanded')).toBe('true');
  expect(focused()).toBe('Report to…');
  await wrapper.get('[role="menuitem"]').trigger('click');
  await flushPromises();
  expect(wrapper.get('[role="menu"]').attributes('aria-label')).toBe('Report T f to');
  expect(wrapper.findAll('[role="menuitem"]').map((b) => b.text())).toEqual(['T g', 'T h']);
  expect(focused()).toBe('T g');
  done();
});

test('the arrow keys, Home and End walk the items, wrapping', async () => {
  const { wrapper, done } = await mountMenu();
  await reportTo(wrapper);
  expect(await key(wrapper, 'ArrowDown')).toBe('T h');
  expect(await key(wrapper, 'ArrowDown')).toBe('T g');
  expect(await key(wrapper, 'ArrowUp')).toBe('T h');
  expect(await key(wrapper, 'Home')).toBe('T g');
  expect(await key(wrapper, 'End')).toBe('T h');
  expect(await key(wrapper, 'x')).toBe('T h');
  done();
});

test('a pick closes the menu, gives the button the focus and re-parents', async () => {
  const { box, wrapper, trigger, done } = await mountMenu();
  await reportTo(wrapper);
  await wrapper.get('[data-parent="g"]').trigger('click');
  expect(wrapper.find('[role="menu"]').exists()).toBe(false);
  expect(document.activeElement).toBe(trigger.element);
  await until(() => box.calls('sessions.setParent').length === 1);
  expect(box.calls('sessions.setParent')).toEqual([{ session: 'f', parent: 'g' }]);
  done();
});

test('Escape closes it and gives the button the focus', async () => {
  const { box, wrapper, trigger, done } = await mountMenu();
  await trigger.trigger('click');
  await flushPromises();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: escape }));
  await flushPromises();
  expect(wrapper.find('[role="menu"]').exists()).toBe(false);
  expect(document.activeElement).toBe(trigger.element);
  expect(box.calls('sessions.setParent')).toEqual([]);
  done();
});

test('the choices running out close it, leaving no Escape closer behind', async () => {
  const { box, wrapper, done } = await mountMenu();
  await reportTo(wrapper);
  expect(escapeStack.open()).toBe(true);
  box.store.state.hierarchy = false;
  await flushPromises();
  expect(wrapper.find('[role="menu"]').exists()).toBe(false);
  expect(escapeStack.open()).toBe(false);
  done();
});

test('a Tab out of it closes it; a move within it does not', async () => {
  const { wrapper, done } = await mountMenu();
  await reportTo(wrapper);
  const [first, second] = wrapper.findAll('[role="menuitem"]');
  await first?.trigger('focusout', { relatedTarget: second?.element });
  expect(wrapper.find('[role="menu"]').exists()).toBe(true);
  await second?.trigger('focusout', { relatedTarget: document.body });
  expect(wrapper.find('[role="menu"]').exists()).toBe(false);
  done();
});
