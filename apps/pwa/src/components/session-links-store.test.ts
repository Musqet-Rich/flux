import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import { defineComponent, h, nextTick, reactive } from 'vue';

import EventItem from './EventItem.vue';
import type { Route } from '../router/create-router.ts';
import { route } from '../router/route.ts';
import type { Store } from '../store/create-store.ts';
import { useSessionLinks } from '../composables/useSessionLinks.ts';

// The session's screens provide the session links from this device's session list and the
// router (session-links.ts): a timeline row names a session by its current title and opens its
// chat.

test("the session's screens' links take titles from the session list and open the chat", async () => {
  const went: Route[] = [];
  const lead = reactive({ session: 'm1', title: 'Release lead' });
  const store = { state: reactive({ sessions: [lead] }) } as unknown as Store;
  const w = mount(
    defineComponent({
      setup() {
        useSessionLinks(store, (to) => {
          went.push(to);
        });
        return () =>
          h(EventItem, {
            event: {
              seq: 1,
              ts: '2026-01-01T00:00:00Z',
              session: 's1',
              type: 'msg.user',
              payload: { text: 'rebase', from: 'manager:m1' },
            },
          });
      },
    }),
  );
  const a = w.find('.sender a.session-link');
  expect(a.text()).toBe('Release lead');
  expect(a.attributes('href')).toBe(route.path({ name: 'session', session: 'm1' }));
  await a.trigger('click');
  expect(went).toEqual([{ name: 'session', session: 'm1' }]);
  // A rename in the session list shows at once.
  lead.title = 'Release lead, renamed';
  await nextTick();
  expect(w.find('.sender a.session-link').text()).toBe('Release lead, renamed');
});
