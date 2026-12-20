import { flushPromises, mount } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import type { TreeSession } from '../tree/tree-types.ts';
import SessionTree from './SessionTree.vue';
import TreeDrawer from './TreeDrawer.vue';

// The phone's tree button, title and drawer (ADR 0042 § 17): the badge, the dialog's focus,
// Back, Escape, backdrop and choices, and the tree kept mounted while the drawer is shut.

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

const mountDrawer = async (sessions: TreeSession[], active: string | null = null) => {
  const box = await pairedStore();
  box.store.state.sessions = sessions;
  const wrapper = mount(TreeDrawer, {
    props: { store: box.store, active, screen: 'session', phone: true },
    attachTo: document.body,
  });
  await flushPromises();
  const done = (): void => {
    wrapper.unmount();
    box.store.stop();
  };
  return { box, wrapper, done };
};

type Wrapper = Awaited<ReturnType<typeof mountDrawer>>['wrapper'];

const shown = (wrapper: Wrapper): boolean =>
  (wrapper.find('.backdrop').element as HTMLElement).style.display !== 'none';

const trigger = (wrapper: Wrapper) => wrapper.get('button.tree-button');

test('the button is badged with the sessions needing you, its title and dot the open one', async () => {
  const { wrapper, done } = await mountDrawer(
    [s('a', 1, { state: 'waiting_user' }), s('b', 2, { state: 'running', title: 'Fix the bug' })],
    'b',
  );
  expect(trigger(wrapper).find('.badge').text()).toBe('1');
  expect(trigger(wrapper).attributes('aria-label')).toBe('Session tree, 1 need you');
  expect(wrapper.find('.here .title').text()).toBe('Fix the bug');
  expect(wrapper.find('.here .dot').classes()).toContain('running');
  done();
});

test("from an attention-capable box, the badge is the box's needs-you alone", async () => {
  const { box, wrapper, done } = await mountDrawer([s('a', 1, { state: 'waiting_user' })]);
  box.store.state.attentionCapable = true;
  await flushPromises();
  expect(trigger(wrapper).find('.badge').exists()).toBe(false);
  box.store.state.sessions = [s('a', 1, { state: 'waiting_user', attention: 'needs_you' })];
  await flushPromises();
  expect(trigger(wrapper).find('.badge').text()).toBe('1');
  done();
});

test('with nothing needing you, something unread shows as a dot; nothing open is Sessions', async () => {
  const { box, wrapper, done } = await mountDrawer([s('a', 1)]);
  expect(trigger(wrapper).find('.unseen').exists()).toBe(false);
  box.store.state.sessions = [s('a', 1, { lastSeq: 9 })];
  await flushPromises();
  expect(trigger(wrapper).find('.badge').exists()).toBe(false);
  expect(trigger(wrapper).find('.unseen').exists()).toBe(true);
  expect(trigger(wrapper).attributes('aria-label')).toBe('Session tree, 1 unread');
  expect(wrapper.find('.here .title').text()).toBe('Sessions');
  done();
});

test('opening moves focus to the open session in a modal dialog; Escape gives it back', async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1), s('b', 2)], 'b');
  const dialog = wrapper.get('[role="dialog"]');
  expect(dialog.attributes('aria-modal')).toBe('true');
  expect(shown(wrapper)).toBe(false);
  await trigger(wrapper).trigger('click');
  await flushPromises();
  expect(shown(wrapper)).toBe(true);
  expect(trigger(wrapper).attributes('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(wrapper.get('[data-session="b"]').element);
  const escape = 'Escape';
  document.dispatchEvent(new KeyboardEvent('keydown', { key: escape }));
  await flushPromises();
  expect(shown(wrapper)).toBe(false);
  expect(document.activeElement).toBe(trigger(wrapper).element);
  done();
});

// The dialog's focus (useModalFocus) also brings the row into sight in a real browser; the tree
// scrolls it too, as it does in the sidebar, where nothing moves the focus.
test('opening scrolls the open session into view in the drawer', async () => {
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
  const { wrapper, done } = await mountDrawer([s('a', 1), s('b', 2)], 'b');
  expect(scroll).not.toHaveBeenCalled();
  await trigger(wrapper).trigger('click');
  await flushPromises();
  expect(scroll.mock.contexts).toEqual([wrapper.get('[data-session="b"]').element]);
  scroll.mockRestore();
  done();
});

test('with no session open the title opens it too, focus on the drawer itself', async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1)]);
  const title = wrapper.get('button.here');
  await title.trigger('click');
  await flushPromises();
  expect(title.attributes('aria-expanded')).toBe('true');
  expect(title.attributes('aria-controls')).toBe('tree-drawer');
  expect(document.activeElement).toBe(wrapper.get('[role="dialog"]').element);
  await wrapper.get('.backdrop').trigger('click');
  expect(document.activeElement).toBe(title.element);
  done();
});

test('a move the drawer did not make shuts it: another session, another screen', async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1), s('b', 2)], 'a');
  await trigger(wrapper).trigger('click');
  await wrapper.setProps({ active: 'b' });
  expect(shown(wrapper)).toBe(false);
  await trigger(wrapper).trigger('click');
  await wrapper.setProps({ screen: 'settings' });
  expect(shown(wrapper)).toBe(false);
  done();
});

// The next Back or pop landing.
const popped = (): Promise<void> =>
  new Promise((resolve) => {
    addEventListener(
      'popstate',
      () => {
        resolve();
      },
      { once: true },
    );
  });

test('Back shuts it through its own history entry, and a choice pops that entry first', async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1)]);
  const before: unknown = history.state;
  const depth = history.length;
  await trigger(wrapper).trigger('click');
  expect([history.length, history.state]).toEqual([depth + 1, { drawer: true }]);
  const back = popped();
  history.back();
  await back;
  await flushPromises();
  expect(shown(wrapper)).toBe(false);
  await trigger(wrapper).trigger('click');
  const pop = popped();
  await wrapper.get('[data-session="a"]').trigger('click');
  // The choice pops the drawer's entry, and the host hears of it.
  await pop;
  expect([wrapper.emitted('select'), history.state]).toEqual([[['a']], before]);
  done();
});

const escapeKey = 'Escape';
const closers: [string, (wrapper: Wrapper) => Promise<unknown>][] = [
  [
    'Escape',
    () => Promise.resolve(document.dispatchEvent(new KeyboardEvent('keydown', { key: escapeKey }))),
  ],
  ['a backdrop tap', (wrapper) => wrapper.get('.backdrop').trigger('click')],
  ['a wide screen', (wrapper) => wrapper.setProps({ phone: false })],
];

test.each(closers)(
  '%s pops the drawer’s entry, so the next Back is not spent on it',
  async (_, shut) => {
    const { wrapper, done } = await mountDrawer([s('a', 1)]);
    const before: unknown = history.state;
    await trigger(wrapper).trigger('click');
    const pop = popped();
    await shut(wrapper);
    await pop;
    expect([shown(wrapper), history.state]).toEqual([false, before]);
    done();
  },
);

test('a move the drawer did not make leaves its entry under the move', async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1), s('b', 2)], 'a');
  await trigger(wrapper).trigger('click');
  await wrapper.setProps({ active: 'b' });
  expect([shown(wrapper), history.state]).toEqual([false, { drawer: true }]);
  done();
});

// The move's own entry sits on top (the router pushed it), so the flip pops nothing.
test('a move and a wide screen in one flush pop nothing', async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1), s('b', 2)], 'a');
  await trigger(wrapper).trigger('click');
  const back = vi.spyOn(history, 'back');
  history.pushState(null, '');
  await wrapper.setProps({ phone: false, active: 'b' });
  expect([shown(wrapper), back.mock.calls.length]).toEqual([false, 0]);
  back.mockRestore();
  done();
});

const tab = 'Tab';
const tabKey = (): boolean =>
  document.dispatchEvent(new KeyboardEvent('keydown', { key: tab, cancelable: true }));

test('a dialog over the drawer keeps its own Tab; a focus fallen out comes back in', async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1)], 'a');
  await trigger(wrapper).trigger('click');
  await flushPromises();
  const over = document.createElement('div');
  over.setAttribute('aria-modal', 'true');
  const inner = document.createElement('button');
  over.append(inner);
  wrapper.get('.drawer').element.append(over);
  inner.focus();
  expect(tabKey()).toBe(true);
  expect(document.activeElement).toBe(inner);
  over.remove();
  expect(document.activeElement).toBe(document.body);
  expect(tabKey()).toBe(false);
  expect(document.activeElement).toBe(wrapper.get('.drawer button').element);
  done();
});

test('a tap on the backdrop closes it, a tap inside does not', async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1)]);
  await trigger(wrapper).trigger('click');
  await wrapper.get('.drawer').trigger('click');
  expect(shown(wrapper)).toBe(true);
  await wrapper.get('.backdrop').trigger('click');
  expect(shown(wrapper)).toBe(false);
  expect(document.activeElement).toBe(trigger(wrapper).element);
  done();
});

test('a row, New session and Archived close it and tell the host', async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1)]);
  await trigger(wrapper).trigger('click');
  await wrapper.get('[data-session="a"]').trigger('click');
  expect(shown(wrapper)).toBe(false);
  await trigger(wrapper).trigger('click');
  await wrapper.get('button.new').trigger('click');
  await trigger(wrapper).trigger('click');
  await wrapper.get('button.archived').trigger('click');
  expect(shown(wrapper)).toBe(false);
  expect(wrapper.emitted('select')).toEqual([['a']]);
  expect(wrapper.emitted('create')).toEqual([[]]);
  expect(wrapper.emitted('archived')).toEqual([[]]);
  done();
});

test('Tab wraps inside the drawer both ways', async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1)], 'a');
  await trigger(wrapper).trigger('click');
  await flushPromises();
  const buttons = wrapper.get('.drawer').findAll('button');
  const first = buttons[0]?.element as HTMLElement;
  const last = buttons.at(-1)?.element as HTMLElement;
  last.focus();
  await wrapper.get('.drawer').trigger('keydown', { key: tab });
  expect(document.activeElement).toBe(first);
  await wrapper.get('.drawer').trigger('keydown', { key: tab, shiftKey: true });
  expect(document.activeElement).toBe(last);
  done();
});

test('the tree stays mounted while shut, and a wide screen closes an open drawer', async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1)]);
  const uid = wrapper.findComponent(SessionTree).vm.$.uid;
  await trigger(wrapper).trigger('click');
  await wrapper.get('.backdrop').trigger('click');
  expect(wrapper.findComponent(SessionTree).exists()).toBe(true);
  await trigger(wrapper).trigger('click');
  await wrapper.setProps({ phone: false });
  expect(shown(wrapper)).toBe(false);
  expect(wrapper.findComponent(SessionTree).vm.$.uid).toBe(uid);
  done();
});

test("shut by a wide screen that hid its opener, the focus goes to the sidebar's tree button", async () => {
  const { wrapper, done } = await mountDrawer([s('a', 1)]);
  const sidebar = document.createElement('button');
  sidebar.id = 'sidebar-tree-button';
  document.body.append(sidebar);
  await trigger(wrapper).trigger('click');
  // Hidden by the host: happy-dom draws no boxes, so the empty rect list says so.
  vi.spyOn(trigger(wrapper).element, 'getClientRects').mockReturnValue(
    [] as unknown as DOMRectList,
  );
  await wrapper.setProps({ phone: false });
  await flushPromises();
  expect(document.activeElement).toBe(sidebar);
  sidebar.remove();
  done();
});
