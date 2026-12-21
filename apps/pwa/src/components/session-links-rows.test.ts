import type { EventPayloads, EventType, FluxEvent } from '@flux/protocol';
import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import { computed, defineComponent, h } from 'vue';

import { rowText } from '../../test/row-text.ts';
import EventItem from './EventItem.vue';
import type { SessionLinks } from './session-links.ts';
import { sessionLinks } from './session-links.ts';

// An `open` card links to the session it opened, and a manager's message names its sender by
// title (short id when this device does not list it), linking there too (session-links.ts).

const titles: Record<string, string> = { s2: 'Fix login, renamed', m1: 'Release lead' };

const opened: string[] = [];
const links: SessionLinks = {
  title: (session) => titles[session],
  href: (session) => `/s/${session}`,
  open: (session) => {
    opened.push(session);
  },
};

// The session's screens provide the links; this stands in for them around one row.
const within = (event: FluxEvent) =>
  mount(
    defineComponent({
      setup() {
        sessionLinks.provide(computed(() => links));
        return () => h(EventItem, { event });
      },
    }),
  );

const ev = <T extends EventType>(type: T, payload: EventPayloads[T]): FluxEvent => ({
  seq: 1,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});

const openOf = (session: string, by?: string): FluxEvent =>
  ev('open', {
    session,
    title: 'Fix login',
    tier: 'lead',
    repo: '/r',
    branch: 'fix',
    harness: 'claude',
    ...(by === undefined ? {} : { by }),
  });

test('an open card links its new session by its title now, and a plain click opens it here', () => {
  opened.length = 0;
  const w = within(openOf('s2', 'm1'));
  const a = w.find('.event-card .body a.session-link');
  expect(a.text()).toBe('Fix login, renamed');
  expect(a.attributes('href')).toBe('/s/s2');
  // A modified click is the browser's: a new tab from the href.
  const modified = new MouseEvent('click', { metaKey: true, bubbles: true, cancelable: true });
  a.element.dispatchEvent(modified);
  expect(modified.defaultPrevented).toBe(false);
  expect(opened).toEqual([]);
  const plain = new MouseEvent('click', { bubbles: true, cancelable: true });
  a.element.dispatchEvent(plain);
  expect(plain.defaultPrevented).toBe(true);
  expect(opened).toEqual(['s2']);
  // The manager that opened it is named and linked too.
  expect(w.find('.event-card dd a.session-link').text()).toBe('Release lead');
  expect(rowText(w.find('.event-card dl'))).toContain('manager Release lead');
});

test('an open card for a session this device does not list keeps the title it was opened with', () => {
  const w = within(openOf('gone'));
  expect(w.find('.event-card .body a.session-link').text()).toBe('Fix login');
});

test("a manager's message names its sender by title, or by short id when unknown", async () => {
  opened.length = 0;
  const known = within(ev('msg.user', { text: 'rebase', from: 'manager:m1' }));
  expect(known.find('.sender').text()).toBe('From manager Release lead');
  await known.find('.sender a.session-link').trigger('click');
  expect(opened).toEqual(['m1']);
  const unknown = within(ev('msg.user', { text: 'rebase', from: 'manager:0123456789abcdef' }));
  expect(unknown.find('.sender').text()).toBe('From manager 01234567');
});

test('without links provided, the open card body is plain text', () => {
  const w = mount(EventItem, {
    props: {
      event: ev('open', {
        session: 's2',
        title: 'Fix login',
        tier: 'lead',
        repo: '/r',
        branch: 'fix',
        harness: 'claude',
      }),
    },
  });
  expect(w.find('.event-card .body a').exists()).toBe(false);
  expect(w.find('.event-card .body').text()).toBe('Fix login');
});
