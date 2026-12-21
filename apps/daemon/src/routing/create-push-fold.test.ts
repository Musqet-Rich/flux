import { expect, test } from 'vitest';

import type { PushMessage } from '../create-notifier.ts';
import { createPushFold } from './create-push-fold.ts';

// § 10's push folding (ADR 0042): the first push goes at once, later ones within a minute go as one
// follow-up a minute after it.

const minute = 60_000;

const rig = () => {
  const clock = { t: 0 };
  const timers: { at: number; run: () => void; live: boolean }[] = [];
  const sent: PushMessage[] = [];
  const fold = createPushFold({
    now: () => clock.t,
    schedule: (run, ms) => {
      const timer = { at: clock.t + ms, run, live: true };
      timers.push(timer);
      return {
        cancel: () => {
          timer.live = false;
        },
      };
    },
  });
  const push = (message: PushMessage): Promise<void> => {
    sent.push(message);
    return Promise.resolve();
  };
  const send = (type: string, summary: string, session = 's'): void => {
    fold.send(push, { session, type, summary });
  };
  const advance = (ms: number): void => {
    clock.t += ms;
    const due = timers.filter((x) => x.live && x.at <= clock.t);
    for (const x of due) x.live = false;
    for (const x of due) x.run();
  };
  return { fold, sent, send, advance };
};

test('one push folded is sent as itself a minute after the last', () => {
  const r = rig();
  r.send('notify', 'one');
  r.advance(30_000);
  r.send('idle', 'two');
  expect(r.sent.map((m) => m.summary)).toEqual(['one']);
  r.advance(30_000);
  expect(r.sent.at(-1)).toEqual({ session: 's', type: 'idle', summary: 'two' });
  r.advance(minute);
  r.send('notify', 'three');
  expect(r.sent).toHaveLength(3);
});

test('a follow-up keeps a common type, else is a plain notify', () => {
  const r = rig();
  r.send('notify', 'one');
  r.send('idle', 'a');
  r.send('idle', 'b');
  r.advance(minute);
  r.send('notify', 'c');
  r.send('idle', 'd');
  r.advance(minute);
  expect(r.sent.slice(1).map((m) => m.type)).toEqual(['idle', 'notify']);
});

test('stopping sends the follow-up now, and its timer no more', () => {
  const r = rig();
  r.send('notify', 'one');
  r.send('notify', 'two');
  r.fold.stop();
  expect(r.sent.map((m) => m.summary)).toEqual(['one', 'two']);
  r.advance(minute);
  expect(r.sent).toHaveLength(2);
});

test("a follow-up names them in order and opens the first one's session", () => {
  const r = rig();
  r.send('notify', 'one');
  r.send('notify', 'two', 'x');
  r.send('storm', 'three', 'y');
  r.fold.stop();
  expect(r.sent.at(-1)).toEqual({
    session: 'x',
    type: 'notify',
    summary: '2 more for you: two; three',
  });
});
