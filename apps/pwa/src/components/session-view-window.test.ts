import type { FluxEvent } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';

import { fakeResizeObserver } from '../../test/fake-resize-observer.ts';
import { fakeScroller } from '../../test/fake-scroller.ts';
import { pairedStore } from '../../test/paired-store.ts';
import { rowText } from '../../test/row-text.ts';
import { until } from '../../test/until.ts';
import SessionView from './SessionView.vue';

// The window of rows a chat keeps in the DOM (useSessionTimeline): a long session renders its
// last 300, sliding with new rows while the operator is at the tail and holding while they are
// scrolled up, with Show earlier and a reply chip widening it.

const { pin, scrollTo } = fakeScroller;
const ts = '2026-01-01T00:00:00Z';

const rows = (from: number, to: number, parent?: string): FluxEvent[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    seq: from + i,
    ts,
    session: 's1',
    type: 'msg.assistant',
    payload: { text: `row ${from + i}` },
    ...(parent === undefined ? {} : { parent }),
  }));

const shown = (wrapper: ReturnType<typeof mount>): [number, string] => [
  wrapper.findAll('.item').length,
  rowText(wrapper.find('.item')),
];

test('main keeps its last 300 rows: sliding at the tail, held while scrolled up', async () => {
  const box = await pairedStore(rows(1, 320));
  const { store, relay, event } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1']?.lastSeq === 320);
  await flushPromises();
  expect(shown(wrapper)).toEqual([300, 'row 21']);
  expect(wrapper.find('.earlier').text()).toBe('Show earlier');
  // At the tail, a new row slides the window: the oldest leaves as the newest lands.
  const el = pin(wrapper.find<HTMLElement>('.timeline').element);
  await scrollTo(el, 800);
  await relay.emit(event(321, 'msg.assistant', { text: 'row 321' }));
  await until(() => store.state.logs['s1']?.lastSeq === 321);
  await flushPromises();
  expect(shown(wrapper)).toEqual([300, 'row 22']);
  expect(el.scrollTop).toBe(1000);
  // Scrolled up, the window holds its top edge: the row being read stays, the new one is
  // counted on the pill, and catching up cuts the window back to size.
  await scrollTo(el, 0);
  await relay.emit(event(322, 'msg.assistant', { text: 'row 322' }));
  await until(() => store.state.logs['s1']?.lastSeq === 322);
  await flushPromises();
  expect(shown(wrapper)).toEqual([301, 'row 22']);
  expect(wrapper.find('.new-activity').text()).toBe('1 new');
  await wrapper.find('.new-activity').trigger('click');
  await flushPromises();
  expect(shown(wrapper)).toEqual([300, 'row 23']);
  expect(el.scrollTop).toBe(1000);
  // Show earlier brings in up to 200 more; here that is all of them.
  await scrollTo(el, 0);
  await wrapper.find('.earlier').trigger('click');
  await flushPromises();
  expect(shown(wrapper)).toEqual([322, 'row 1']);
  expect(wrapper.find('.earlier').exists()).toBe(false);
  expect(wrapper.find('.new-activity').exists()).toBe(false);
  store.stop();
});

test('a reply chip widens the window to the message it quotes before scrolling to it', async () => {
  const events = rows(1, 309);
  events.push({
    seq: 310,
    ts,
    session: 's1',
    type: 'msg.user',
    payload: { text: 'B', replyTo: 1 },
  });
  const box = await pairedStore(events);
  const { store } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1']?.lastSeq === 310);
  await flushPromises();
  expect(shown(wrapper)).toEqual([300, 'row 11']);
  expect(wrapper.find('[data-seq="1"]').exists()).toBe(false);
  // happy-dom's scrollIntoView is a no-op; the spy's contexts say which row was scrolled to.
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
  await wrapper.find('.user .quote').trigger('click');
  await flushPromises();
  expect(rowText(wrapper.find('[data-seq="1"]'))).toBe('row 1');
  expect(shown(wrapper)).toEqual([310, 'row 1']);
  const targets: unknown[] = scroll.mock.contexts;
  expect(targets).toEqual([wrapper.find('[data-seq="1"]').element]);
  scroll.mockRestore();
  store.stop();
});

// The store holds only the newest events of a long log, so the rows wanted may have to be read
// back first: by Show earlier, and by a reply chip whose message is further back still.
// Between them here, lines the chat does not show.
test('Show earlier and a reply chip reach rows the store no longer holds', async () => {
  const raw = { type: 'raw', payload: { agent: 'claude', data: {} } };
  const events: FluxEvent[] = [
    ...rows(1, 260),
    ...rows(261, 14_900).map((row) => Object.assign(row, raw)),
    ...rows(14_901, 14_999),
    { seq: 15_000, ts, session: 's1', type: 'msg.user', payload: { text: 'B', replyTo: 30 } },
  ];
  const { store } = await pairedStore(events);
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1']?.lastSeq === 15_000);
  await flushPromises();
  expect(store.state.logs['s1']?.events).toHaveLength(2000);
  expect(shown(wrapper)).toEqual([100, 'row 14901']);
  const el = pin(wrapper.find<HTMLElement>('.timeline').element);
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
  await scrollTo(el, 0);
  await wrapper.find('.earlier').trigger('click');
  await vi.waitFor(() => {
    expect(shown(wrapper)).toEqual([300, 'row 61']);
  });
  await wrapper.find('.user .quote').trigger('click');
  await vi.waitFor(() => {
    expect(scroll).toHaveBeenCalledTimes(1);
  });
  const targets: unknown[] = scroll.mock.contexts;
  expect(targets).toEqual([wrapper.find('[data-seq="30"]').element]);
  expect(shown(wrapper)).toEqual([331, 'row 30']);
  scroll.mockRestore();
  store.stop();
});

// A read back can take a while, and seqs are each session's own.
test('a quote still being read when another session opens scrolls nothing there', async () => {
  const raw = { type: 'raw', payload: { agent: 'claude', data: {} } };
  const reply = {
    seq: 15_000,
    ts,
    session: 's1',
    type: 'msg.user',
    payload: { text: 'B', replyTo: 30 },
  };
  const quiet = rows(1, 14_900).map((row) => Object.assign(row, raw));
  const logs = new Map([
    ['s1', [...quiet, ...rows(14_901, 14_999), reply]],
    ['s2', rows(1, 60).map((row) => Object.assign(row, { session: 's2' }))],
  ]);
  const { store } = await pairedStore([], {
    'events.sync': (p) => ({
      events: (logs.get(p.session) as FluxEvent[]).slice(p.since),
      complete: true,
    }),
  });
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1']?.lastSeq === 15_000);
  await flushPromises();
  const read = Promise.withResolvers<FluxEvent[]>();
  vi.spyOn(store, 'older').mockReturnValue(read.promise);
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
  await wrapper.find('.user .quote').trigger('click');
  await wrapper.setProps({ session: 's2' });
  await until(() => store.state.logs['s2']?.lastSeq === 60);
  await flushPromises();
  expect(wrapper.find('[data-seq="30"]').exists()).toBe(true);
  read.resolve([]);
  await flushPromises();
  expect(scroll).not.toHaveBeenCalled();
  scroll.mockRestore();
  store.stop();
});

// Main has few rows among the newest, so more come in above by themselves.
test('rows read back as a session opens leave it at its end', async () => {
  const events = [...rows(1, 400), ...rows(401, 13_000, 'u1'), ...rows(13_001, 13_010)];
  const { store } = await pairedStore(events);
  const read = Promise.withResolvers<FluxEvent[]>();
  vi.spyOn(store, 'older').mockReturnValueOnce(read.promise);
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1']?.lastSeq === 13_010);
  await flushPromises();
  expect(shown(wrapper)).toEqual([10, 'row 13001']);
  const el = pin(wrapper.find<HTMLElement>('.timeline').element);
  await scrollTo(el, 790);
  read.resolve(rows(1, 3010));
  await flushPromises();
  expect(wrapper.findAll('.item')).toHaveLength(300);
  expect(el.scrollTop).toBe(1000);
  store.stop();
});

const started = (taskId: string, toolUseId: string, description: string): unknown => ({
  taskId,
  toolUseId,
  description,
  agentType: 'Explore',
  background: false,
});

// Hundreds of rows per task is normal; the last 300 render and a button brings the rest.
test('a long subagent chat shows its last 300 rows until asked for earlier ones', async () => {
  const events: FluxEvent[] = [
    { seq: 1, ts, session: 's1', type: 'task.started', payload: started('t1', 'u1', 'Long') },
    ...rows(2, 352, 'u1'),
  ];
  const box = await pairedStore(events);
  const { store } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1']?.lastSeq === 352);
  await flushPromises();
  await wrapper.findAll('.agents .row')[1]?.trigger('click');
  await flushPromises();
  expect(shown(wrapper)).toEqual([300, 'row 53']);
  expect(wrapper.find('.earlier').text()).toBe('Show earlier');
  // The operator is at the top to press it; the rows it brings in are old, not new activity.
  const el = pin(wrapper.find<HTMLElement>('.timeline').element);
  await scrollTo(el, 0);
  await wrapper.find('.earlier').trigger('click');
  await flushPromises();
  expect(shown(wrapper)).toEqual([351, 'row 2']);
  expect(wrapper.find('.earlier').exists()).toBe(false);
  expect(wrapper.find('.new-activity').exists()).toBe(false);
  expect(el.scrollTop).toBe(0);
  store.stop();
});

// The composer growing a line takes it from the bottom of the timeline. At the tail the last
// lines would slide under it, so the view jumps back to the end; scrolled up it stays put and
// no pill appears, since nothing new arrived. The composer's ResizeObserver is a fake fired by
// hand, happy-dom's never calling back.
test('the timeline holds the tail as the composer grows, and stays put when scrolled up', async () => {
  fakeResizeObserver.install();
  const box = await pairedStore(rows(1, 5));
  const { store } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1']?.lastSeq === 5);
  await flushPromises();
  const el = pin(wrapper.find<HTMLElement>('.timeline').element);
  await scrollTo(el, 800);
  fakeResizeObserver.fire();
  await flushPromises();
  expect(el.scrollTop).toBe(1000);
  await scrollTo(el, 0);
  fakeResizeObserver.fire();
  await flushPromises();
  expect(el.scrollTop).toBe(0);
  expect(wrapper.find('.new-activity').exists()).toBe(false);
  fakeResizeObserver.uninstall();
  store.stop();
});
