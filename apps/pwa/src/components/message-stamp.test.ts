import type { FluxEvent } from '@flux/protocol';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import EventItem from './EventItem.vue';
import { messageTime } from './message-time.ts';

// Each bubble ends with the time the box logged the message, never the time it was drawn.

const now = new Date(2026, 11, 5, 15, 0);
const ev = (type: string, payload: unknown, ts: string): FluxEvent => ({
  seq: 1,
  ts,
  session: 's1',
  type,
  payload,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});
// Registered last so it runs first: every bubble unmounts, and the shared midnight timer
// (useToday) stops, while the fake clock is still in place.
enableAutoUnmount(afterEach);

test("both sides' bubbles show the logged time, with the full date and time as the title", () => {
  const ts = new Date(2026, 11, 5, 9, 7).toISOString();
  for (const type of ['msg.user', 'msg.assistant']) {
    const item = mount(EventItem, { props: { event: ev(type, { text: 'hi' }, ts) } });
    const stamp = item.find('.item > time.stamp');
    expect(stamp.text()).toBe(messageTime(ts, now)?.short);
    expect(stamp.attributes('datetime')).toBe(ts);
    expect(stamp.attributes('title')).toBe(messageTime(ts, now)?.full);
    // Last in the bubble, under the text.
    expect(item.find('.item').element.lastElementChild).toBe(stamp.element);
  }
});

test("an earlier day's message shows its date, from history as from the live stream", () => {
  const ts = new Date(2026, 10, 30, 18, 45).toISOString();
  const item = mount(EventItem, { props: { event: ev('msg.assistant', { text: 'old' }, ts) } });
  const short = item.find('.stamp').text();
  expect(short).toBe(messageTime(ts, now)?.short);
  expect(short).toContain('18:45');
  expect(short).not.toBe('18:45');
});

test('a bubble left open overnight gains its date once the day turns', async () => {
  vi.setSystemTime(new Date(2026, 11, 5, 23, 59, 30));
  const ts = new Date(2026, 11, 5, 23, 58).toISOString();
  const item = mount(EventItem, { props: { event: ev('msg.user', { text: 'late' }, ts) } });
  expect(item.find('.stamp').text()).toBe(messageTime(ts, new Date())?.short);
  await vi.advanceTimersByTimeAsync(31_000);
  // Past midnight the same message is yesterday's, so it gains its date.
  expect(item.find('.stamp').text()).toBe(messageTime(ts, new Date())?.short);
  expect(item.find('.stamp').text()).not.toBe(messageTime(ts, new Date(ts))?.short);
});

test('held and dropped bubbles keep their stamp; rows that are not bubbles have none', () => {
  const ts = new Date(2026, 11, 5, 9, 7).toISOString();
  const held = mount(EventItem, {
    props: { event: ev('msg.user', { text: 'wait', deferred: true }, ts), held: 'held' },
  });
  expect(held.find('.stamp').text()).toBe(messageTime(ts, now)?.short);
  const note = mount(EventItem, {
    props: { event: ev('session.renamed', { title: 'Fix login' }, ts) },
  });
  expect(note.find('.stamp').exists()).toBe(false);
  const fromBox = mount(EventItem, {
    props: { event: ev('msg.user', { text: 'compact now' }, ts), self: true },
  });
  expect(fromBox.find('.stamp').exists()).toBe(false);
});

test('a timestamp that does not parse leaves the bubble without a stamp', () => {
  const item = mount(EventItem, { props: { event: ev('msg.user', { text: 'x' }, 'garbage') } });
  expect(item.find('.stamp').exists()).toBe(false);
  expect(item.text()).toBe('x');
});
