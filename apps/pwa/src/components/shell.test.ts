import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

import type { ComponentPublicInstance } from 'vue';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import type { RouterHistory } from '../router/create-router.ts';
import { createRouter } from '../router/create-router.ts';
import DaemonPicker from './DaemonPicker.vue';
import Shell from './Shell.vue';
import TreeDrawer from './TreeDrawer.vue';
import TreeSidebar from './TreeSidebar.vue';

// Shell owns the Help entry point: its button opens the Help page and, on a help session created
// there, navigates to it. It also groups the sessions screen into one
// container (the scroll itself is checked in e2e). The routed screens are stubbed so the test
// stays on the shell's own wiring. Every mounted shell is unmounted after its test, so the
// header's resource meter stops its timers before the file's DOM is torn down.

enableAutoUnmount(afterEach);

const memoryHistory = (): RouterHistory => {
  let path = '/';
  return {
    location: () => ({ pathname: path, search: '' }),
    push: (p) => {
      path = p;
    },
    replace: (p) => {
      path = p;
    },
    listen: () => {},
  };
};

const stubs = {
  SessionScreens: true,
  SettingsView: true,
  NewSessionView: true,
  ArchivedSessions: true,
  StatusBar: true,
  CommandRunner: true,
  SpendView: true,
  HelpView: true,
};

const helpSummary = {
  session: 'help-1',
  title: 'q',
  repo: '/data/help',
  branch: 'help-abc123',
  harness: 'claude' as const,
  state: 'idle' as const,
  lastSeq: 1,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

test('renders the help button before the gear and opens the Help page on click', async () => {
  const box = await pairedStore([]);
  const router = createRouter(memoryHistory());
  const wrapper = mount(Shell, { props: { store: box.store, router }, global: { stubs } });
  const info = wrapper.get('button[aria-label="Help"]');
  expect(info.find('svg').attributes('data-icon')).toBe('help');
  expect(info.attributes('title')).toBe('Help');
  const buttons = wrapper.findAll('header button').map((b) => b.attributes('aria-label'));
  expect(buttons.indexOf('Help')).toBe(buttons.indexOf('Settings') - 1);
  expect(wrapper.find('help-view-stub').exists()).toBe(false);
  await info.trigger('click');
  expect(router.current.route).toEqual({ name: 'help' });
  expect(wrapper.find('help-view-stub').exists()).toBe(true);
  expect(info.classes()).toContain('active');
  box.store.stop();
});

test('the command-runner button opens the runner view (ADR 0026)', async () => {
  const box = await pairedStore([]);
  const router = createRouter(memoryHistory());
  const wrapper = mount(Shell, { props: { store: box.store, router }, global: { stubs } });
  const button = wrapper.get('button[aria-label="Command runner"]');
  expect(button.attributes('title')).toBe('Run a command');
  expect(wrapper.find('command-runner-stub').exists()).toBe(false);
  await button.trigger('click');
  expect(router.current.route).toMatchObject({ name: 'runner' });
  expect(wrapper.find('command-runner-stub').exists()).toBe(true);
  box.store.stop();
});

test('the Spend button shows once the box answers spend.read and opens the page', async () => {
  const since = { today: '2026-12-21T00:00:00Z', week: '2026-12-15T00:00:00Z' };
  const box = await pairedStore([], {
    'spend.read': () => ({ accounts: [], leads: [], unmanaged: [], since }),
  });
  const router = createRouter(memoryHistory());
  const wrapper = mount(Shell, { props: { store: box.store, router }, global: { stubs } });
  await until(() => box.store.state.spend !== null);
  await flushPromises();
  await wrapper.get('button[aria-label="Spend"]').trigger('click');
  expect(router.current.route).toEqual({ name: 'spend' });
  expect(wrapper.find('spend-view-stub').exists()).toBe(true);
  box.store.stop();
});

test('a daemon without spend.read shows no Spend button', async () => {
  const box = await pairedStore([]);
  const router = createRouter(memoryHistory());
  const wrapper = mount(Shell, { props: { store: box.store, router }, global: { stubs } });
  await until(() => box.store.state.spend === 'none');
  await flushPromises();
  expect(wrapper.find('button[aria-label="Spend"]').exists()).toBe(false);
  box.store.stop();
});

test('a spend.read that fails for another reason leaves the Spend button showing', async () => {
  const box = await pairedStore([]);
  box.relay.refuseCall('spend.read', 'internal');
  const router = createRouter(memoryHistory());
  const wrapper = mount(Shell, { props: { store: box.store, router }, global: { stubs } });
  // The header's probe is under way; this read folds into it and ends after it.
  await box.store.refreshSpend();
  await flushPromises();
  expect(box.relay.calls.some((c) => c.method === 'spend.read')).toBe(true);
  expect(box.store.state.spend).toBeNull();
  expect(wrapper.find('button[aria-label="Spend"]').exists()).toBe(true);
  box.store.stop();
});

test('navigates to a help session created on the Help page', async () => {
  const box = await pairedStore([]);
  const router = createRouter(memoryHistory());
  const wrapper = mount(Shell, { props: { store: box.store, router }, global: { stubs } });
  await wrapper.get('button[aria-label="Help"]').trigger('click');
  (wrapper.findComponent({ name: 'HelpView' }).vm as ComponentPublicInstance).$emit(
    'created',
    helpSummary,
  );
  await flushPromises();
  expect(router.current.route).toMatchObject({ name: 'session', session: 'help-1' });
  box.store.stop();
});

test('the sessions screen groups the empty state and the archived list in one container', async () => {
  const box = await pairedStore([]);
  const router = createRouter(memoryHistory());
  const wrapper = mount(Shell, { props: { store: box.store, router }, global: { stubs } });
  const list = wrapper.get('main > .list');
  expect(list.find('.empty').exists()).toBe(true);
  expect(list.find('archived-sessions-stub').exists()).toBe(true);
  box.store.stop();
});

// The media query for the 48rem line, a phone below it (ADR 0042 § 17).
const screen = (phone: boolean): void => {
  vi.spyOn(window, 'matchMedia').mockReturnValue({
    matches: !phone,
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as MediaQueryList);
};

const header = async (phone: boolean) => {
  screen(phone);
  const box = await pairedStore([]);
  const router = createRouter(memoryHistory());
  const wrapper = mount(Shell, {
    props: { store: box.store, router },
    global: { stubs: { ...stubs, TreeDrawer: true } },
  });
  vi.restoreAllMocks();
  return { box, router, wrapper };
};

test('a phone header is the tree button and title; the sidebar is hidden', async () => {
  const { box, router, wrapper } = await header(true);
  router.go({ name: 'new' });
  expect(wrapper.get('tree-drawer-stub').attributes('style')).toBeUndefined();
  expect(wrapper.get('aside.sidebar').attributes('style')).toBe('display: none;');
  expect(wrapper.find('header.top').findComponent(DaemonPicker).exists()).toBe(false);
  wrapper.findComponent(TreeDrawer).vm.$emit('archived');
  await flushPromises();
  expect(router.current.route).toEqual({ name: 'sessions' });
  box.store.stop();
});

test('a wide screen has the tree in the sidebar, and the drawer hidden', async () => {
  const { box, router, wrapper } = await header(false);
  expect(wrapper.get('tree-drawer-stub').attributes('style')).toBe('display: none;');
  expect(wrapper.get('aside.sidebar').attributes('style')).toBeUndefined();
  expect(wrapper.get('aside.sidebar').findComponent(DaemonPicker).exists()).toBe(true);
  const sidebar = wrapper.findComponent(TreeSidebar);
  sidebar.vm.$emit('select', 'a');
  await flushPromises();
  expect(router.current.route).toEqual({ name: 'session', session: 'a' });
  expect(sidebar.props('paned')).toBe(false);
  router.go({ name: 'changes', session: 'a' });
  await flushPromises();
  expect(sidebar.props('paned')).toBe(true);
  box.store.stop();
});

// The status bar gets the open session's account and its account's windows; from a box that
// sends no accounts, the newest live windows and no account; on a session without
// readings from a box that does, no windows rather than another account's.
test('the status bar shows the open session account and usage', async () => {
  const box = await pairedStore([]);
  const router = createRouter(memoryHistory());
  const wrapper = mount(Shell, { props: { store: box.store, router }, global: { stubs } });
  const live = [{ name: 'five_hour', utilisation: 0.1, resetsAt: '2026-12-05T01:00:00.000Z' }];
  const usage = [{ name: 'seven_day', utilisation: 0.3, resetsAt: '2026-12-09T00:00:00.000Z' }];
  const account = { kind: 'oauth', email: 'someone@example.com' };
  const s1 = box.store.state.sessions[0] as object;
  box.store.state.rateWindows = live;
  const bar = wrapper.findComponent({ name: 'StatusBar' });
  router.go({ name: 'session', session: 's1' });
  await flushPromises();
  expect([bar.props('account'), bar.props('rateWindows')]).toEqual([null, live]);
  Object.assign(s1, { account, usage });
  await flushPromises();
  expect([bar.props('account'), bar.props('rateWindows')]).toEqual([account, usage]);
  Reflect.deleteProperty(s1, 'usage');
  await flushPromises();
  expect([bar.props('account'), bar.props('rateWindows')]).toEqual([account, []]);
  router.go({ name: 'sessions' });
  await flushPromises();
  expect([bar.props('account'), bar.props('rateWindows')]).toEqual([null, []]);
  box.store.stop();
});

const usageAt = (utilisation: number) => [
  { name: 'five_hour', utilisation, resetsAt: '2026-12-05T01:00:00.000Z' },
];

// Off a session the box's own account is the one its live sessions agree on.
test('off a session the status bar shows the windows of the account the box is on, or none', async () => {
  const box = await pairedStore([]);
  const router = createRouter(memoryHistory());
  const wrapper = mount(Shell, { props: { store: box.store, router }, global: { stubs } });
  const base = { ...(box.store.state.sessions[0] as object) };
  const on = (email: string, used: number, extra: object = {}) => ({
    ...base,
    session: `${email}-${used}`,
    account: { kind: 'oauth', email },
    usage: usageAt(used),
    ...extra,
  });
  const shown = async (sessions: object[]): Promise<unknown> => {
    Object.assign(box.store.state, { sessions });
    await flushPromises();
    return wrapper.findComponent({ name: 'StatusBar' }).props('rateWindows');
  };
  box.store.state.rateWindows = usageAt(0.9);
  router.go({ name: 'sessions' });
  const old = on('alice@example.com', 0.8, { archived: true });
  const current = on('bob@example.com', 0.2);
  expect(await shown([old, current, { ...current, session: 'b2' }])).toEqual(usageAt(0.2));
  expect(await shown([on('alice@example.com', 0.8), current])).toEqual([]);
  expect(await shown([old])).toEqual([]);
  expect(await shown([on('', 0.3, { account: { kind: 'api_key' } })])).toEqual([]);
  box.store.stop();
});
