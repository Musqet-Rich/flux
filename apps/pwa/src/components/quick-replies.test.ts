import type { FluxEvent } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import Composer from './Composer.vue';
import QuickReplies from './QuickReplies.vue';

// ADR 0063 § 3: a top-level session's `flux_choices` are buttons above the message box. A tap
// sends the option as the operator's message and leaves the box, its draft and its focus alone;
// the buttons go on a tap, on an answer typed instead, or at the next turn.

let seq = 0;
const row = (type: string, payload: unknown): FluxEvent => {
  seq += 1;
  return { seq, ts: '2026-01-01T00:00:00Z', session: 's1', type, payload };
};
const offer = (...options: string[]) => [
  row('turn.started', { provenance: ['operator'] }),
  row('choices', { options }),
  row('msg.assistant', { text: 'Which one?' }),
];
const yes = (): Promise<boolean> => Promise.resolve(true);
const labels = (w: ReturnType<typeof mount>): string[] => w.findAll('.choice').map((b) => b.text());

test('a tap sends the option once and the buttons go; a failed send brings them back', async () => {
  const sent: string[] = [];
  // Each send waits for the test to settle it, so the buttons can be seen while it is out.
  const settles: ((ok: boolean) => void)[] = [];
  const send = (text: string): Promise<boolean> => {
    sent.push(text);
    return new Promise((resolve) => {
      settles.push(resolve);
    });
  };
  const w = mount(QuickReplies, { props: { events: offer('Merge', 'Wait'), send } });
  expect(labels(w)).toEqual(['Merge', 'Wait']);
  await w.findAll('.choice')[0]?.trigger('click');
  expect(w.find('.choices').exists()).toBe(false);
  expect(sent).toEqual(['Merge']);
  settles[0]?.(false);
  await flushPromises();
  expect(labels(w)).toEqual(['Merge', 'Wait']);
  await w.findAll('.choice')[1]?.trigger('click');
  settles[1]?.(true);
  await flushPromises();
  expect(sent).toEqual(['Merge', 'Wait']);
  expect(w.find('.choices').exists()).toBe(false);
  // A later offer is a new one, and shows.
  await w.setProps({ events: offer('Again') });
  expect(labels(w)).toEqual(['Again']);
});

test('a pressed button does not take the focus from the box', () => {
  const w = mount(QuickReplies, { props: { events: offer('Yes'), send: yes } });
  const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  w.find('.choice').element.dispatchEvent(press);
  expect(press.defaultPrevented).toBe(true);
});

test('none offered shows nothing', () => {
  const w = mount(QuickReplies, { props: { events: [], send: yes } });
  expect(w.find('.choices').exists()).toBe(false);
});

test('in the composer, a tap sends only the option and keeps the draft; typing answers too', async () => {
  const box = await pairedStore([], { 'agent.send': () => ({ seq: 99 }) });
  await box.store.open('s1');
  const wrapper = mount(Composer, {
    props: { store: box.store, session: 's1', comments: [], reply: null, hint: '', busy: false },
    attachTo: document.body,
  });
  // The box's log for s1 starts at seq 1, in order, one row after another.
  seq = 0;
  await offer('Ship it', 'Hold').reduce(
    (before, e) => before.then(() => box.relay.emit(e)),
    Promise.resolve(),
  );
  // The DOM is not reactive, so the wait is on the log, then a render.
  const logged = (n: number) => until(() => box.store.state.logs['s1']?.events.length === n);
  await logged(3);
  await flushPromises();
  expect(labels(wrapper)).toEqual(['Ship it', 'Hold']);
  const area = wrapper.find('textarea');
  await area.setValue('half a thought');
  area.element.focus();
  // A click with no pointer (`detail` 0) is a keyboard press: the box takes the focus back.
  wrapper.find<HTMLButtonElement>('.choice').element.focus();
  await wrapper.findAll('.choice')[0]?.trigger('click');
  await until(() => box.calls('agent.send').length === 1);
  expect(box.calls('agent.send')).toEqual([{ session: 's1', text: 'Ship it' }]);
  expect(area.element.value).toBe('half a thought');
  expect(document.activeElement).toBe(area.element);
  expect(wrapper.emitted('sent')).toHaveLength(1);
  // The next offer goes when the operator answers in the box instead.
  const last = seq;
  await box.relay.emit(box.event(last + 1, 'choices', { options: ['Again'] }));
  await logged(4);
  await flushPromises();
  expect(labels(wrapper)).toEqual(['Again']);
  await box.relay.emit(box.event(last + 2, 'msg.user', { text: 'no', from: 'operator' }));
  await logged(5);
  await flushPromises();
  expect(wrapper.find('.choices').exists()).toBe(false);
  wrapper.unmount();
  box.store.stop();
});

test('in the composer, a pointer tap leaves the focus where it is, so a closed keyboard stays closed', async () => {
  const box = await pairedStore([], { 'agent.send': () => ({ seq: 99 }) });
  await box.store.open('s1');
  const wrapper = mount(Composer, {
    props: { store: box.store, session: 's1', comments: [], reply: null, hint: '', busy: false },
    attachTo: document.body,
  });
  seq = 0;
  await offer('Ship it', 'Hold').reduce(
    (before, e) => before.then(() => box.relay.emit(e)),
    Promise.resolve(),
  );
  await until(() => box.store.state.logs['s1']?.events.length === 3);
  await flushPromises();
  const area = wrapper.find('textarea');
  area.element.blur();
  // A tap is a click with a pointer (`detail` 1 or more).
  await wrapper.findAll('.choice')[1]?.trigger('click', { detail: 1 });
  await until(() => box.calls('agent.send').length === 1);
  expect(box.calls('agent.send')).toEqual([{ session: 's1', text: 'Hold' }]);
  expect(document.activeElement).toBe(document.body);
  wrapper.unmount();
  box.store.stop();
});
