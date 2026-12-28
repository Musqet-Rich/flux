import type { Frame } from '@flux/protocol';
import type { PretendFluxd } from '@flux/pretend-fluxd';
import { clocks, pretendFluxd } from '@flux/pretend-fluxd';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { long } from '../../test/made-up.ts';
import type { SentCommand } from './commander.ts';
import { Connection } from './connection.ts';
import type { SessionFeed } from './live-session.ts';
import type { Seam } from './seam.ts';

// A message that is lost on its way to a box, and then meets one whose disk is full.

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

type Take = (frame: Frame) => 'lose' | 'refuse' | 'pass';

// `take` says what becomes of each command on its way to the box.
const between = (box: PretendFluxd, take: Take): Seam => ({
  open: (events) => {
    const line = box.open(events);
    const send = (frame: Frame): void => {
      const isCommand = frame.type === 'req' && frame.method === 'command.send';
      const fate = isCommand ? take(frame) : 'pass';
      if (fate === 'pass') line.send(frame);
      if (fate !== 'refuse' || frame.type !== 'req') return;
      const error = { code: 'failed', text: 'the disk is full' };
      const answer: Frame = { type: 'res', id: frame.id, ok: false, error };
      clocks.real.after(5, () => {
        events.frame(answer);
      });
    };
    return { ...line, send };
  },
});

interface Story {
  box: PretendFluxd;
  connection: Connection;
  session: string;
  feed: SessionFeed;
  sent: SentCommand;
  free: () => void;
}

const start = async (): Promise<Story> => {
  const box = pretendFluxd({ clock: clocks.real, pace: 20, delay: 5 });
  const fates: ReturnType<Take>[] = ['lose'];
  let after: ReturnType<Take> = 'refuse';
  const seam = between(box, () => fates.shift() ?? after);
  const connection = new Connection(seam, { version: '3.0.0' });
  await vi.advanceTimersByTimeAsync(20);
  const session = long(connection.sessions.now());
  const feed = connection.follow(session);
  const sent = connection.command('session.send', session, {
    message: { text: 'Only once' },
    mode: 'steer',
  });
  box.cut();
  await vi.advanceTimersByTimeAsync(1000);
  const free = (): void => {
    after = 'pass';
  };
  return { box, connection, session, feed, sent, free };
};

const given = (feed: SessionFeed): number =>
  feed
    .now()
    .entries.filter(({ kind }) => kind === 'msg.user')
    .filter((one) => JSON.stringify(one).includes('Only once')).length;

test('the agent gets it once, and until then it is on its way and not refused', async () => {
  const { box, connection, feed, sent, free } = await start();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent.now()).toEqual({ state: 'sending' });
  expect(given(feed)).toBe(0);
  free();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(sent.now().state).toBe('done');
  for (let breaks = 0; breaks < 3; breaks += 1) {
    box.cut();
    vi.advanceTimersByTime(60_000);
  }
  expect(given(feed)).toBe(1);
  connection.close();
});

test('withdrawn while it is on its way, it never gets to the agent', async () => {
  const { box, connection, session, feed, sent, free } = await start();
  free();
  const cancel = connection.command('cancel', session, { command: sent.id });
  await vi.advanceTimersByTimeAsync(20);
  expect(cancel.now()).toEqual({ state: 'done', answer: { inTime: true } });
  expect(sent.now()).toEqual({ state: 'refused', code: 'cancelled' });
  box.cut();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(given(feed)).toBe(0);
  connection.close();
});
