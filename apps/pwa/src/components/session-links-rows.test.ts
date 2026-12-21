import type { EventPayloads, EventType, FluxEvent } from '@flux/protocol';
import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import { computed, defineComponent, h, reactive } from 'vue';

import { useSessionLinks } from '../composables/useSessionLinks.ts';
import type { Route } from '../router/create-router.ts';
import { route } from '../router/route.ts';
import type { Store } from '../store/create-store.ts';
import EventItem from './EventItem.vue';
import type { SessionLinks } from './session-links.ts';
import { sessionLinks } from './session-links.ts';

// An `open` card links to the session it opened, and a manager's message names its sender by
// title (short id when this device does not list it), linking there too (session-links.ts).

const titles: Record<string, string> = { s2: 'Fix login', m1: 'Release lead' };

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

test('an open card links its new session, and a plain click opens it here', async () => {
  opened.length = 0;
  const w = within(
    ev('open', {
      session: 's2',
      title: 'Fix login',
      tier: 'lead',
      repo: '/r',
      branch: 'fix',
      harness: 'claude',
    }),
  );
  const a = w.find('.event-card .body a.session-link');
  expect(a.text()).toBe('Fix login');
  expect(a.attributes('href')).toBe('/s/s2');
  await a.trigger('click', { metaKey: true });
  expect(opened).toEqual([]);
  await a.trigger('click');
  expect(opened).toEqual(['s2']);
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

test("the session's screens' links take titles from the session list and open the chat", async () => {
  const went: Route[] = [];
  const store = {
    state: reactive({ sessions: [{ session: 'm1', title: 'Release lead' }] }),
  } as unknown as Store;
  const w = mount(
    defineComponent({
      setup() {
        useSessionLinks(store, (to) => {
          went.push(to);
        });
        return () =>
          h(EventItem, { event: ev('msg.user', { text: 'rebase', from: 'manager:m1' }) });
      },
    }),
  );
  const a = w.find('.sender a.session-link');
  expect(a.text()).toBe('Release lead');
  expect(a.attributes('href')).toBe(route.path({ name: 'session', session: 'm1' }));
  await a.trigger('click');
  expect(went).toEqual([{ name: 'session', session: 'm1' }]);
});
