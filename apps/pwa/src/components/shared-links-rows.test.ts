import type { FluxEvent } from '@flux/protocol';
import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import { computed, defineComponent, h } from 'vue';

import type { SharedLinks } from '../markdown/render-markdown.ts';
import { sharedLinks } from '../markdown/shared-links.ts';
import EventItem from './EventItem.vue';
import LiveBubble from './LiveBubble.vue';

// ADR 0063 § 9.3: a path into the shared folder links wherever the agent's words render, a
// report card and the reply still streaming included, as it does in a finished reply.

const links: SharedLinks = {
  place: { root: '/home/op/.flux/files', home: '/home/op' },
  href: (target) => `#${target.path}`,
  open: () => {},
};

// The session's screens provide the links; this stands in for them around one row.
const within = (row: () => ReturnType<typeof h>) =>
  mount(
    defineComponent({
      setup() {
        sharedLinks.provide(computed(() => links));
        return row;
      },
    }),
  );

const hrefs = (w: ReturnType<typeof within>): (string | undefined)[] =>
  w.findAll('a.shared-path').map((a) => a.attributes('href'));

test("a report card links the shared folder's paths in its status and next step", () => {
  const event: FluxEvent = {
    seq: 1,
    ts: '2026-01-01T00:00:00Z',
    session: 's1',
    type: 'report',
    payload: {
      kind: 'done',
      status: 'Wrote ~/.flux/files/out/r.md',
      needs: 'none',
      next: 'read /home/op/.flux/files/plan.md',
    },
  };
  const w = within(() => h(EventItem, { event }));
  expect(hrefs(w)).toEqual(['#out/r.md', '#plan.md']);
});

test('the streaming reply links them too', () => {
  const props = { streaming: 'see ~/.flux/files/a.md', thinking: null, compacting: false };
  const w = within(() => h(LiveBubble, props));
  expect(hrefs(w)).toEqual(['#a.md']);
});
