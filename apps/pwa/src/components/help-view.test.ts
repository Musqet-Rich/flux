import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

import type { ComponentPublicInstance } from 'vue';

import { ClientError } from '../client/client-error.ts';
import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import HelpView from './HelpView.vue';

// The page shows whatever the open daemon answers to `manual.read`: these manuals are not the one
// the daemon ships, so a copy bundled in the app could not pass.

const older =
  '# An older manual\n\nKept short.\n\n## Pairing\n\nScan the code.\n\n## Updating\n\nRun `flux update`.\n';

const helpBox = (markdown = older) => pairedStore([], { 'manual.read': () => ({ markdown }) });

const loaded = async (box: Awaited<ReturnType<typeof helpBox>>) => {
  const wrapper = mount(HelpView, { props: { store: box.store }, attachTo: document.body });
  await until(() => box.store.state.manual !== null);
  await flushPromises();
  return wrapper;
};

afterEach(() => {
  vi.restoreAllMocks();
});

test("renders the daemon's own manual, with its ## headings as the index, from one read", async () => {
  const box = await helpBox();
  const wrapper = await loaded(box);
  expect(wrapper.get('.index h2').text()).toBe('An older manual');
  expect(wrapper.findAll('.index button').map((b) => b.text())).toEqual(['Pairing', 'Updating']);
  const parts = wrapper.findAll('section.part');
  expect(parts.map((p) => p.attributes('id'))).toEqual(['manual-pairing', 'manual-updating']);
  expect(parts[0]?.text()).toContain('Scan the code.');
  expect(parts[1]?.find('code').text()).toBe('flux update');
  expect(wrapper.text()).toContain('Kept short.');
  expect(box.relay.calls.filter((c) => c.method === 'manual.read')).toHaveLength(1);
  wrapper.unmount();
  box.store.stop();
});

test('an index entry scrolls the page to its heading, not the frame, nor the URL', async () => {
  const box = await helpBox();
  const wrapper = await loaded(box);
  const scroller = wrapper.get('.body').element;
  const scrolled = vi.spyOn(scroller, 'scrollTo').mockImplementation(() => {});
  const into = vi.spyOn(Element.prototype, 'scrollIntoView');
  const target = wrapper.get('#manual-updating').element;
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 500, 300, 40));
  const before = window.location.href;
  await wrapper.findAll('.index button')[1]?.trigger('click');
  expect(scrolled.mock.calls).toEqual([[{ top: 488 }]]);
  expect(into).not.toHaveBeenCalled();
  expect(window.location.href).toBe(before);
  wrapper.unmount();
  box.store.stop();
});

test('the manual reflows: its wrapped lines join', async () => {
  const box = await helpBox('## Wrapped\n\nOne line\nwrapped `in a\nspan`.\n');
  const wrapper = await loaded(box);
  expect(wrapper.get('#manual-wrapped p').text()).toBe('One line wrapped in a span.');
  expect(wrapper.find('#manual-wrapped br').exists()).toBe(false);
  wrapper.unmount();
  box.store.stop();
});

test('a daemon without manual.read says so and still offers the question box', async () => {
  const box = await pairedStore([]);
  const wrapper = mount(HelpView, { props: { store: box.store } });
  await until(() => box.store.state.manual === 'none');
  await flushPromises();
  expect(wrapper.get('.hint').text()).toContain('no manual to show');
  expect(wrapper.find('textarea').exists()).toBe(true);
  expect(wrapper.find('.index').exists()).toBe(false);
  wrapper.unmount();
  box.store.stop();
});

test('a read that fails for another reason keeps loading, and Reload tries again', async () => {
  // Reads fail until the box recovers.
  const read = vi.fn<() => { markdown: string }>(() => {
    throw new ClientError('internal', 'busy');
  });
  const box = await pairedStore([], { 'manual.read': read });
  const wrapper = mount(HelpView, { props: { store: box.store } });
  await box.store.refreshManual();
  await flushPromises();
  expect(box.store.state.manual).toBeNull();
  expect(wrapper.get('.hint').text()).toBe('Loading…');
  read.mockReturnValue({ markdown: older });
  await wrapper.get('button[aria-label="Reload the manual"]').trigger('click');
  await until(() => box.store.state.manual !== null);
  await flushPromises();
  expect(wrapper.get('section.part h2').text()).toBe('Pairing');
  wrapper.unmount();
  box.store.stop();
});

test('a help session created from the question box is passed on', async () => {
  const box = await helpBox();
  const wrapper = await loaded(box);
  const summary = { session: 'help-1' };
  (wrapper.findComponent({ name: 'HelpAsk' }).vm as ComponentPublicInstance).$emit(
    'created',
    summary,
  );
  expect(wrapper.emitted('created')?.[0]).toEqual([summary]);
  await wrapper.get('button[aria-label="Back to sessions"]').trigger('click');
  expect(wrapper.emitted('back')).toHaveLength(1);
  wrapper.unmount();
  box.store.stop();
});
