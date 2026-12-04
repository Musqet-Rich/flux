import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import type { TreeSession } from '../tree/tree-types.ts';
import SessionTree from './SessionTree.vue';
import TreeSidebar from './TreeSidebar.vue';

// The wide screen's sidebar (ADR 0042 § 17): the tree beside the screen, folded to its rail by
// the tree button and kept so on this device, squeezed to the rail by a panel route under 64rem
// without saving, hidden on a phone.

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

// A window `width` px wide, for the 48rem and 64rem media queries.
const screen = (width: number): void => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: width >= (query.includes('64rem') ? 1024 : 768),
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
};

const mountSidebar = async (width: number, paned = false) => {
  screen(width);
  const box = await pairedStore();
  box.store.state.sessions = [s('a', { state: 'waiting_user' })];
  const wrapper = mount(TreeSidebar, {
    props: { store: box.store, active: null, paned },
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
  done();
});
