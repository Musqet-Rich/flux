import type { ProcessEntry } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import type { Handlers } from '../../test/fake-relay.ts';
import { until } from '../../test/until.ts';
import ProcessesView from './ProcessesView.vue';

// The session panel's Processes tab (ADR 0063 § 14): a started process appears and an exited one
// leaves the list as the `process` frames restate it, Stop asks first (naming the command and
// warning about the agent's tool servers), its confirm sends one `process.stop` and the row goes
// once the box answers, a session with none shows an empty list said in words, and a daemon
// without the registry says it keeps none.

const dev: ProcessEntry = { pid: 4242, command: 'pnpm dev', started: '2026-12-21T10:00:00Z' };
const watcher: ProcessEntry = {
  pid: 4300,
  command: 'tsc --watch',
  started: '2026-12-21T11:58:30Z',
};

afterEach(() => {
  vi.useRealTimers();
});

const view = async (handlers: Handlers, paned = false) => {
  // Only the clock is faked, for the ages; the timers stay real for the link.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
  const box = await pairedStore([], handlers);
  await until(() => box.store.state.daemon === 'box');
  // Attached, so the focus can be read.
  const wrapper = mount(ProcessesView, {
    props: { store: box.store, session: 's1', paned },
    attachTo: document.body,
  });
  await until(() => box.store.state.processes['s1'] !== undefined);
  await flushPromises();
  return { box, wrapper };
};

const rows = (wrapper: Awaited<ReturnType<typeof view>>['wrapper']) =>
  wrapper.findAll('li').map((li) => [li.find('.command').text(), li.find('.meta').text()]);

test('the list is read on open; a started process appears and an exited one leaves', async () => {
  const { box, wrapper } = await view({ 'process.list': () => ({ processes: [dev] }) });
  expect(box.calls('process.list')).toEqual([{ session: 's1' }]);
  expect(rows(wrapper)).toEqual([['pnpm dev', 'pid 4242 · 2h']]);
  await box.relay.ephemeral({ type: 'process', session: 's1', processes: [dev, watcher] });
  await until(() => box.store.state.processes['s1']?.length === 2);
  await flushPromises();
  expect(rows(wrapper)).toEqual([
    ['pnpm dev', 'pid 4242 · 2h'],
    ['tsc --watch', 'pid 4300 · 1m'],
  ]);
  // Another session's frame leaves this list alone.
  await box.relay.ephemeral({ type: 'process', session: 's2', processes: [] });
  await box.relay.ephemeral({ type: 'process', session: 's1', processes: [watcher] });
  await until(() => box.store.state.processes['s1']?.length === 1);
  await flushPromises();
  expect(rows(wrapper)).toEqual([['tsc --watch', 'pid 4300 · 1m']]);
  wrapper.unmount();
  box.store.stop();
});

test('Stop asks first, naming the command; Cancel sends nothing', async () => {
  const { box, wrapper } = await view({
    'process.list': () => ({ processes: [dev] }),
    'process.stop': () => ({}),
  });
  await wrapper.find('[aria-label="Stop process 4242"]').trigger('click');
  await flushPromises();
  const confirm = wrapper.find('[aria-label="Confirm stopping process 4242"]');
  expect(document.activeElement).toBe(confirm.find('.cancel').element);
  expect(confirm.find('code').text()).toBe('pnpm dev');
  expect(confirm.text()).toContain('can break the agent');
  await confirm.find('.cancel').trigger('click');
  await flushPromises();
  expect(wrapper.find('.confirm').exists()).toBe(false);
  expect(document.activeElement).toBe(wrapper.find('[aria-label="Stop process 4242"]').element);
  expect(box.calls('process.stop')).toEqual([]);
  wrapper.unmount();
  box.store.stop();
});

test('the confirm sends one call however often pressed, and the row goes once answered', async () => {
  const { box, wrapper } = await view({
    'process.list': () => ({ processes: [dev, watcher] }),
    'process.stop': () => ({}),
  });
  await wrapper.find('[aria-label="Stop process 4242"]').trigger('click');
  const yes = wrapper.find('.confirm .danger');
  void yes.trigger('click');
  void yes.trigger('click');
  await until(() => box.store.state.processes['s1']?.length === 1);
  await flushPromises();
  expect(box.calls('process.stop')).toEqual([{ session: 's1', pid: 4242 }]);
  expect(rows(wrapper)).toEqual([['tsc --watch', 'pid 4300 · 1m']]);
  expect(document.activeElement).toBe(wrapper.find('.title').element);
  wrapper.unmount();
  box.store.stop();
});

test('a confirm left open does not carry over to a reused pid', async () => {
  const { box, wrapper } = await view({ 'process.list': () => ({ processes: [dev] }) });
  await wrapper.find('[aria-label="Stop process 4242"]').trigger('click');
  expect(wrapper.find('.confirm').exists()).toBe(true);
  const reused = { ...dev, command: 'node server.js', started: '2026-12-21T11:59:00Z' };
  await box.relay.ephemeral({ type: 'process', session: 's1', processes: [reused] });
  await until(() => JSON.stringify(box.store.state.processes['s1']) === JSON.stringify([reused]));
  await flushPromises();
  expect(wrapper.find('.confirm').exists()).toBe(false);
  expect(wrapper.find('[aria-label="Stop process 4242"]').exists()).toBe(true);
  wrapper.unmount();
  box.store.stop();
});

test('a session with none shows the empty list in words', async () => {
  const { box, wrapper } = await view({ 'process.list': () => ({ processes: [] }) });
  expect(wrapper.find('ul').exists()).toBe(false);
  expect(wrapper.text()).toContain('No processes running.');
  wrapper.unmount();
  box.store.stop();
});

test('a daemon without the registry says it keeps no list', async () => {
  const { box, wrapper } = await view({});
  expect(wrapper.text()).toContain('keeps no list of processes');
  wrapper.unmount();
  box.store.stop();
});

test('the Back to the chat shows on a phone, not in the pane', async () => {
  const phone = await view({ 'process.list': () => ({ processes: [] }) });
  await phone.wrapper.find('[aria-label="Back to session"]').trigger('click');
  expect(phone.wrapper.emitted('back')).toHaveLength(1);
  phone.wrapper.unmount();
  phone.box.store.stop();
  const paned = await view({ 'process.list': () => ({ processes: [] }) }, true);
  expect(paned.wrapper.find('[aria-label="Back to session"]').exists()).toBe(false);
  paned.wrapper.unmount();
  paned.box.store.stop();
});
