import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import type { TreeSession } from '../tree/tree-types.ts';
import SessionTree from './SessionTree.vue';
import TreeSidebar from './TreeSidebar.vue';

// The wide screen's sidebar (ADR 0042 § 17): the tree beside the screen, its tree button leading
// the tree's header, folded by it to a rail holding only that button and kept so on this device,
// squeezed to the rail by a panel route under 64rem without saving, hidden on a phone.

const s = (session: string, extra: Partial<TreeSession> = {}): TreeSession => ({
  session,
  title: `T ${session}`,
  repo: '/r',
  branch: 'b',
  harness: 'claude',
  state: 'idle',
  lastSeq: 5,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: 't',
  ...extra,
});

const foldKey = 'flux.sidebarFolded';

// The width, in px, each media query starts at.
const breakpoints: Record<string, number> = {
  '(min-width: 48rem)': 768,
  '(min-width: 64rem)': 1024,
};
const matches = (query: string, width: number): boolean =>
  width >= (breakpoints[query] ?? Number.POSITIVE_INFINITY);

// A window `width` px wide; `resize` tells every query's listener of a new width.
const listeners: [string, (event: MediaQueryListEvent) => void][] = [];
const screen = (width: number): void => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: matches(query, width),
        addEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) => {
          listeners.push([query, listener]);
        },
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
};
const resize = (width: number): void => {
  for (const [query, listener] of listeners) {
    listener({ matches: matches(query, width) } as MediaQueryListEvent);
  }
};

const mountSidebar = async (width: number, paned = false) => {
  screen(width);
  const box = await pairedStore();
  box.store.state.sessions = [s('a', { state: 'waiting_user' })];
  const wrapper = mount(TreeSidebar, {
    props: { store: box.store, active: null, paned },
    attachTo: document.body,
  });
  await flushPromises();
  const done = (): void => {
    wrapper.unmount();
    box.store.stop();
  };
  return { wrapper, done };
};

type Wrapper = Awaited<ReturnType<typeof mountSidebar>>['wrapper'];

const open = (wrapper: Wrapper): boolean =>
  (wrapper.get('#tree-sidebar').element as HTMLElement).style.display !== 'none';

const button = (wrapper: Wrapper) => wrapper.get('#sidebar-tree-button');

afterEach(() => {
  listeners.length = 0;
  vi.restoreAllMocks();
  localStorage.clear();
});

test('wide, the tree is open; the button folds it to a rail that keeps the badge', async () => {
  const { wrapper, done } = await mountSidebar(1280);
  expect(open(wrapper)).toBe(true);
  expect(button(wrapper).attributes('aria-expanded')).toBe('true');
  expect(wrapper.findComponent(SessionTree).props('hearsChord')).toBe(true);
  await button(wrapper).trigger('click');
  expect(open(wrapper)).toBe(false);
  expect(wrapper.classes()).toContain('folded');
  expect(button(wrapper).find('.badge').text()).toBe('1');
  expect(button(wrapper).attributes('aria-label')).toBe('Session tree, box, 1 need you');
  expect(button(wrapper).attributes('title')).toBe('Session tree, box, 1 need you');
  await button(wrapper).trigger('click');
  expect(button(wrapper).attributes('aria-label')).toBe('Session tree, 1 need you');
  done();
});

test('the fold is kept on this device', async () => {
  const first = await mountSidebar(1280);
  await button(first.wrapper).trigger('click');
  expect(localStorage.getItem(foldKey)).toBe('true');
  first.done();
  const second = await mountSidebar(1280);
  expect(open(second.wrapper)).toBe(false);
  await button(second.wrapper).trigger('click');
  expect(localStorage.getItem(foldKey)).toBe('false');
  second.done();
});

test('between 48rem and 64rem a pane squeezes it to the rail, unsaved, the button peeking', async () => {
  const { wrapper, done } = await mountSidebar(900, true);
  expect(open(wrapper)).toBe(false);
  await button(wrapper).trigger('click');
  expect(open(wrapper)).toBe(true);
  await button(wrapper).trigger('click');
  await button(wrapper).trigger('click');
  await wrapper.setProps({ paned: false });
  expect(open(wrapper)).toBe(true);
  await wrapper.setProps({ paned: true });
  expect(open(wrapper)).toBe(false);
  expect(localStorage.getItem(foldKey)).toBeNull();
  done();
});

test('from 64rem the pane sits beside it', async () => {
  const { wrapper, done } = await mountSidebar(1280, true);
  expect(open(wrapper)).toBe(true);
  done();
});

test('a phone hides it, its tree mounted but deaf to the chord', async () => {
  const { wrapper, done } = await mountSidebar(375);
  expect(wrapper.attributes('style')).toBe('display: none;');
  expect(wrapper.findComponent(SessionTree).props('hearsChord')).toBe(false);
  expect(wrapper.findComponent(SessionTree).props('shown')).toBe(false);
  done();
});

test('the tree is shown, for scrolling its open row into view, only while unfolded', async () => {
  const { wrapper, done } = await mountSidebar(1280);
  const shown = (): unknown => wrapper.findComponent(SessionTree).props('shown');
  expect(shown()).toBe(true);
  await button(wrapper).trigger('click');
  expect(shown()).toBe(false);
  await button(wrapper).trigger('click');
  expect(shown()).toBe(true);
  done();
});

test("narrowed to a phone with the focus inside, it hands the focus to the drawer's button", async () => {
  const { wrapper, done } = await mountSidebar(1280);
  const drawer = document.createElement('button');
  drawer.id = 'drawer-tree-button';
  document.body.append(drawer);
  (button(wrapper).element as HTMLElement).focus();
  resize(375);
  await flushPromises();
  await new Promise((resolve) => {
    requestAnimationFrame(resolve);
  });
  expect(document.activeElement).toBe(drawer);
  drawer.remove();
  done();
});

const frame = (): Promise<unknown> =>
  new Promise((resolve) => {
    requestAnimationFrame(resolve);
  });

test('widened again before the next frame, or gone, it hands nothing over', async () => {
  const { wrapper, done } = await mountSidebar(1280);
  const drawer = document.createElement('button');
  drawer.id = 'drawer-tree-button';
  document.body.append(drawer);
  const own = button(wrapper).element as HTMLElement;
  own.focus();
  resize(375);
  await flushPromises();
  resize(1280);
  await frame();
  expect(document.activeElement).toBe(own);
  resize(375);
  await flushPromises();
  done();
  await frame();
  expect(document.activeElement).not.toBe(drawer);
  drawer.remove();
});

test("open, the button leads the tree's header and no rail is drawn; folded, the rail holds it", async () => {
  const { wrapper, done } = await mountSidebar(1280);
  expect(wrapper.find('.rail').exists()).toBe(false);
  expect(wrapper.get('header.top').element.firstElementChild?.id).toBe('sidebar-tree-button');
  expect(wrapper.findAll('#sidebar-tree-button')).toHaveLength(1);
  await button(wrapper).trigger('click');
  expect(wrapper.get('.rail').find('#sidebar-tree-button').exists()).toBe(true);
  expect(wrapper.findAll('#sidebar-tree-button')).toHaveLength(1);
  expect(button(wrapper).attributes('aria-expanded')).toBe('false');
  done();
});

test('the focus follows the button between the header and the rail', async () => {
  const { wrapper, done } = await mountSidebar(1280);
  (button(wrapper).element as HTMLElement).focus();
  await button(wrapper).trigger('click');
  await flushPromises();
  expect(document.activeElement).toBe(button(wrapper).element);
  expect(wrapper.get('.rail').element.contains(document.activeElement)).toBe(true);
  await button(wrapper).trigger('click');
  await flushPromises();
  expect(document.activeElement).toBe(button(wrapper).element);
  expect(wrapper.get('header.top').element.contains(document.activeElement)).toBe(true);
  done();
});

test('a fold the button did not make (a pane squeezing it) moves no focus', async () => {
  const { wrapper, done } = await mountSidebar(900);
  const elsewhere = document.createElement('input');
  document.body.append(elsewhere);
  elsewhere.focus();
  await wrapper.setProps({ paned: true });
  await flushPromises();
  expect(open(wrapper)).toBe(false);
  expect(document.activeElement).toBe(elsewhere);
  elsewhere.remove();
  done();
});

test('a fold the button did not make (Back closing a pane) keeps the focus on the button', async () => {
  const { wrapper, done } = await mountSidebar(900, true);
  (button(wrapper).element as HTMLElement).focus();
  expect(wrapper.find('.rail #sidebar-tree-button').exists()).toBe(true);
  await wrapper.setProps({ paned: false });
  await flushPromises();
  expect(wrapper.get('header.top').element.contains(document.activeElement)).toBe(true);
  expect(document.activeElement?.id).toBe('sidebar-tree-button');
  await wrapper.setProps({ paned: true });
  await flushPromises();
  expect(wrapper.get('.rail').element.contains(document.activeElement)).toBe(true);
  done();
});
