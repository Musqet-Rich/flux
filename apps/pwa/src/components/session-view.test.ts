import type { FluxEvent } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { rowText } from '../../test/row-text.ts';
import { until } from '../../test/until.ts';
import Composer from './Composer.vue';
import SessionView from './SessionView.vue';

// The session screen's main chat: the log and its asks, what the log keeps but does not show,
// sending with comments and replies, Stop from the composer, a failed action, and thumbnails.
// Streaming and scrolling are in session-view-streaming, subagents and their strip in
// session-view-subagents.

const ref = { path: 'a.ts', rev: 'worktree', range: { startLine: 1, endLine: 1 } };

test('renders the log and an older build’s ask, streams, sends with pending comments', async () => {
  const box = await pairedStore([], {
    'agent.send': () => ({ seq: 5 }),
  });
  const { store, relay, event } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1'] !== undefined);
  await relay.emit(event(1, 'msg.user', { text: 'hello' }));
  await relay.emit(event(2, 'comment.added', { commentId: 'c1', ref, text: 'nit' }));
  await relay.emit(
    event(3, 'ask', { askId: 'q', question: 'Go?', options: ['yes'], timeoutAt: 'x' }),
  );
  await until(() => store.state.logs['s1']?.lastSeq === 3);
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 4, text: 'thinking' });
  await until(() => store.state.logs['s1']?.streaming === 'thinking');
  await flushPromises();
  expect(wrapper.findAll('.item').length).toBe(3);
  expect(wrapper.find('.streaming').text()).toBe('thinking');
  expect(wrapper.find('.where').text()).toBe('/repos/r (flux/one)');
  // Nothing answers it: the ask card went with flux_ask (ADR 0063 slice 9).
  expect(wrapper.find('.ask').exists()).toBe(false);
  expect(wrapper.find('.tray .where').text()).toBe('a.ts:1');
  await wrapper.find('textarea').setValue('do it');
  await wrapper.find('form.row').trigger('submit');
  await until(() => box.calls('agent.send').length === 1);
  expect(box.calls('agent.send')).toEqual([{ session: 's1', text: 'do it', commentIds: ['c1'] }]);
  await until(() => Reflect.get(wrapper.findComponent(Composer).vm, 'sending') === false);
  await flushPromises();
  expect(wrapper.find('textarea').element.value).toBe('');
  store.stop();
});

// Hooks and streaming envelopes arrive as `raw`, half a dozen around every reply; rate limits
// live in the status bar; a subagent repeats `files.changed` on every write, and its count rides
// the Changes button. None belong in the timeline, but all stay in the log.
test('raw, rate_limit and files.changed are kept in the log but not shown', async () => {
  const box = await pairedStore([]);
  const { store, relay, event } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1'] !== undefined);
  await relay.emit(event(1, 'raw', { agent: 'claude', data: { type: 'system' } }));
  await relay.emit(event(2, 'msg.assistant', { text: 'hi' }));
  await relay.emit(event(3, 'rate_limit', { windows: [] }));
  await relay.emit(event(4, 'files.changed', { files: [{ path: 'a.ts', status: 'M' }] }));
  await until(() => store.state.logs['s1']?.lastSeq === 4);
  await flushPromises();
  expect(store.state.logs['s1']?.events.length).toBe(4);
  expect(wrapper.findAll('.item').map((i) => rowText(i))).toEqual(['hi']);
  expect(wrapper.find('.toolbar button[aria-label="Changes and files, 1 changed"]').exists()).toBe(
    true,
  );
  store.stop();
});

test('a failed action keeps the draft and surfaces the box error', async () => {
  const box = await pairedStore([]);
  const { store } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1'] !== undefined);
  await wrapper.find('textarea').setValue('keep me');
  await wrapper.find('form.row').trigger('submit');
  await until(() => store.state.error?.message === 'no agent.send');
  await until(() => Reflect.get(wrapper.findComponent(Composer).vm, 'sending') === false);
  expect(wrapper.find('textarea').element.value).toBe('keep me');
  store.stop();
});

// The send waits for the log, so the operator can be elsewhere before it lands: back on the
// session it is still on its way, and another session is not held up by it.
test('a message on its way is not offered again on coming back, and holds up no other session', async () => {
  const seen: unknown[] = [];
  const box = await pairedStore([], { 'agent.send': () => ({ seq: 1 }) });
  const { store } = box;
  const open = () => mount(SessionView, { props: { store, session: 's1' } });
  const first = open();
  await until(() => store.state.logs['s1'] !== undefined);
  await first.find('textarea').setValue('once');
  await first.find('form.row').trigger('submit');
  first.unmount();
  const again = open();
  await again.find('form.row').trigger('submit');
  seen.push(Reflect.get(again.findComponent(Composer).vm, 'sending'));
  await again.setProps({ session: 's2' });
  seen.push(Reflect.get(again.findComponent(Composer).vm, 'sending'));
  expect(seen).toEqual([true, false]);
  await until(() => store.composer('s1').sending === undefined);
  expect(box.calls('agent.send')).toEqual([{ session: 's1', text: 'once' }]);
  store.stop();
});

// On main's chat Stop is the composer's send button while the box is empty; the toolbar keeps
// one button for the side pane (Changes, with Files as its other tab).
test('offers to stop a running agent from the composer and asks the box to interrupt', async () => {
  const box = await pairedStore([], { 'agent.interrupt': () => ({}) });
  const { store, relay, event } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  const labels = (): (string | undefined)[] =>
    wrapper.findAll('.toolbar button').map((b) => b.attributes('aria-label'));
  expect(labels()).toEqual(['Changes and files, 0 changed', 'Session menu']);
  await relay.emit(event(1, 'session.state', { state: 'running' }));
  await until(() => store.state.sessions[0]?.state === 'running');
  await flushPromises();
  expect(labels()).toEqual(['Changes and files, 0 changed', 'Session menu']);
  // A draft in the box makes the composer's button Send, so the toolbar has the Stop.
  await wrapper.find('textarea').setValue('wait');
  expect(labels()).toEqual(['Stop', 'Changes and files, 0 changed', 'Session menu']);
  await wrapper.find('textarea').setValue('');
  expect(labels()).toEqual(['Changes and files, 0 changed', 'Session menu']);
  await wrapper.find('.composer button[aria-label="Stop"]').trigger('click');
  await until(() => box.calls('agent.interrupt').length === 1);
  expect(box.calls('agent.interrupt')).toEqual([{ session: 's1' }]);
  await wrapper.find('.toolbar button').trigger('click');
  expect(wrapper.emitted('changes')).toEqual([[]]);
  store.stop();
});

test('reply from a bubble menu sends replyTo, shows the chip, and clears on send', async () => {
  const box = await pairedStore([], { 'agent.send': () => ({ seq: 2 }) });
  const { store, relay, event } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1'] !== undefined);
  await relay.emit(event(1, 'msg.assistant', { text: 'Two options:\n\nA or B' }));
  await until(() => store.state.logs['s1']?.lastSeq === 1);
  await flushPromises();
  await wrapper.find('.assistant .trigger').trigger('click');
  await wrapper.findAll('.assistant [role="menuitem"]')[1]?.trigger('click');
  expect(wrapper.find('.composer .reply .who').text()).toBe('Replying to the agent');
  expect(wrapper.find('.composer .reply .line').text()).toBe('Two options:');
  await wrapper.find('textarea').setValue('B');
  await wrapper.find('form.row').trigger('submit');
  await until(() => box.calls('agent.send').length === 1);
  expect(box.calls('agent.send')).toEqual([{ session: 's1', text: 'B', replyTo: 1 }]);
  await until(() => Reflect.get(wrapper.findComponent(Composer).vm, 'sending') === false);
  await flushPromises();
  expect(wrapper.find('.composer .reply').exists()).toBe(false);
  await relay.emit(event(2, 'msg.user', { text: 'B', replyTo: 1 }));
  await until(() => store.state.logs['s1']?.lastSeq === 2);
  await flushPromises();
  expect(wrapper.find('.user .quote').text()).toBe('Two options:');
  await wrapper.find('.user .trigger').trigger('click');
  await wrapper.findAll('.user [role="menuitem"]')[1]?.trigger('click');
  expect(wrapper.find('.composer .reply .who').text()).toBe('Replying to you');
  await wrapper.find('.composer .reply button').trigger('click');
  expect(wrapper.find('.composer .reply').exists()).toBe(false);
  store.stop();
});

// Reopened from the list, a session's rows are in the store before the view mounts, and its
// thumbnails went when it was left: they are fetched again on mount, not only on new rows.
test('thumbnails are fetched again when a session already loaded is shown again', async () => {
  const image = { id: 'img-1', name: 'shot.png', mime: 'image/png', size: 1, image: true };
  const row: FluxEvent = {
    seq: 1,
    ts: 't',
    session: 's1',
    type: 'msg.user',
    payload: { text: 'see', attachments: [image] },
  };
  const { store, calls } = await pairedStore([row], {
    'attach.read': () => ({ data: 'AA==', size: 1, mime: 'image/png', name: 'shot.png' }),
  });
  const first = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.thumbs['img-1'] !== undefined);
  await flushPromises();
  expect(first.find('.files img').exists()).toBe(true);
  first.unmount();
  expect(store.state.thumbs).toEqual({});
  const again = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.thumbs['img-1'] !== undefined);
  expect(calls('attach.read')).toHaveLength(2);
  await flushPromises();
  expect(again.find('.files img').exists()).toBe(true);
  again.unmount();
  store.stop();
});

// The answer to a send can come when the screen is on another session, whose seqs are its own.
test('a reply sent from one session leaves the reply being written in another', async () => {
  const { store, relay, event } = await pairedStore([]);
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1'] !== undefined);
  await relay.emit(event(1, 'msg.assistant', { text: 'A or B?' }));
  await until(() => store.state.logs['s1']?.lastSeq === 1);
  await flushPromises();
  await wrapper.find('.assistant .trigger').trigger('click');
  await wrapper.findAll('.assistant [role="menuitem"]')[1]?.trigger('click');
  const replied = wrapper.findComponent(Composer).props('replied') as (
    session: string,
    seq: number,
  ) => void;
  replied('s2', 1);
  await flushPromises();
  expect(wrapper.find('.composer .reply').exists()).toBe(true);
  replied('s1', 1);
  await flushPromises();
  expect(wrapper.find('.composer .reply').exists()).toBe(false);
  store.stop();
});
