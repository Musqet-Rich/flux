// @vitest-environment happy-dom
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { box, result } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { watched } from '../connection/watched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { openApp } from './open-app.ts';

// What is written stays over a reload of the same tab, as with F5.

const reply = {
  entry: { log: 'box-box-box-box-box-01.run1', seq: 7 },
  from: 'agent',
  text: 'Done',
};

beforeEach(() => {
  sessionStorage.clear();
  // happy-dom has none.
  vi.stubGlobal('visualViewport', null);
  // The app asks its relay which version it serves.
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}')));
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
});

// The app as it is opened by a page of this tab, for this member.
const openedAt = (self = 'me'): { parts: AppParts; seam: HandSeam } => {
  const membership = { self, removed: watched([]), remove: () => {} };
  const seam = new HandSeam({ membership });
  const parts = openApp(window)(seam, true);
  onTestFinished(() => {
    parts.connection.close();
  });
  return { parts, seam };
};
const opened = (self?: string): AppParts => openedAt(self).parts;
// What the browser says as the page goes. All pages of a test are in one window here, and the last one
// that was opened has the last word, as it is the only one in a browser.
const leave = (): void => {
  window.dispatchEvent(new Event('pagehide'));
};

test('what was typed and what it answers are there after a reload, each in its own session', () => {
  const before = opened();
  before.drafts.of('one').set('half a thought');
  before.drafts.replyOf('two').set(reply);
  before.fresh.draft.set('a new one');
  leave();
  const after = opened();
  expect(after.drafts.written()).toEqual([['one', 'half a thought']]);
  expect(after.drafts.replies()).toEqual([['two', reply]]);
  expect(after.fresh.draft.now()).toBe('a new one');
});

test('it is there after one more reload too, and gone once it was sent or removed', () => {
  opened().drafts.of('one').set('half a thought');
  leave();
  const second = opened();
  second.drafts.replyOf('one').set(reply);
  leave();
  const third = opened();
  expect(third.drafts.written()).toEqual([['one', 'half a thought']]);
  expect(third.drafts.replies()).toEqual([['one', reply]]);
  // As a send and the cross of the chip do.
  third.drafts.of('one').set('');
  third.drafts.replyOf('one').set(undefined);
  leave();
  expect(sessionStorage).toHaveLength(0);
  const fourth = opened();
  expect(fourth.drafts.written()).toEqual([]);
  expect(fourth.drafts.replies()).toEqual([]);
});

test('while the page is open nothing of it is kept, so a copy of the tab begins with nothing', () => {
  opened().drafts.of('one').set('half a thought');
  leave();
  opened();
  expect(sessionStorage).toHaveLength(0);
});

test('a browser that is in another network by then gets none of it', () => {
  opened().fresh.draft.set('a new one');
  leave();
  expect(opened('another').fresh.draft.now()).toBe('');
});

interface Begun {
  parts: AppParts;
  seam: HandSeam;
  // What its box says of it.
  says: (state: string, more?: object) => void;
}

// A new session that was sent off, beside a draft in another one.
const begun = (): Begun => {
  const { parts, seam } = openedAt();
  seam.line.hello();
  parts.drafts.of('one').set('half a thought');
  parts.fresh.draft.set('do the work');
  parts.fresh.start(box);
  const { id } = seam.line.last('command.send').params as { id: string };
  return {
    parts,
    seam,
    says: (state, more) => {
      seam.line.entries(result(1, { id, state, code: null, ...more }));
    },
  };
};

test.each<[string, (one: Begun) => void | Promise<void>]>([
  [
    'has taken',
    async ({ seam, parts }) => {
      seam.line.answer(seam.line.last('command.send'), {});
      await vi.waitFor(() => {
        expect(parts.fresh.starting.now()).toMatchObject({ state: 'accepted' });
      });
    },
  ],
  [
    'is making',
    ({ says }) => {
      says('started');
    },
  ],
  [
    'has made, and that is not in the list yet',
    ({ says }) => {
      says('done', { answer: { session: `${box}-new` } });
    },
  ],
])('a new session that its box %s is not started a second time after a reload', async (_, then) => {
  const one = begun();
  await then(one);
  leave();
  const { parts, seam } = openedAt();
  seam.line.hello();
  expect(parts.fresh.draft.now()).toBe('');
  parts.fresh.start(box);
  expect(seam.line.asked('command.send')).toEqual([]);
  expect(parts.drafts.written()).toEqual([['one', 'half a thought']]);
});

test('with nothing but such a session nothing is kept', () => {
  const { parts, says } = begun();
  parts.drafts.of('one').set('');
  says('started');
  leave();
  expect(sessionStorage).toHaveLength(0);
});

test.each<[string, string, (one: Begun) => void]>([
  ['is on its way', 'sending', () => {}],
  [
    'was not answered in time',
    'no_answer',
    () => {
      vi.advanceTimersByTime(15 * 24 * 3600 * 1000);
    },
  ],
  [
    'was refused',
    'refused',
    ({ says }) => {
      says('refused', { code: 'not_possible' });
    },
  ],
])('the text of a new session that %s is there after a reload', (_, stands, then) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const one = begun();
  then(one);
  expect(Object.values(one.parts.fresh.starting.now())).toContain(stands);
  leave();
  expect(opened().fresh.draft.now()).toBe('do the work');
});
