import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';
import { isReactive, toRaw } from 'vue';

import { storeInternals } from '../../test/store-internals.ts';
import { createSessionLog } from '../client/create-session-log.ts';
import { logWindow } from './log-window.ts';
import { sessionFacts } from './session-facts.ts';

// What memory holds of a log, however long the log is: the bound that keeps the app's heap down.

const { size, slack, most } = logWindow;
const run = (from: number, to: number, type = 'msg.assistant'): FluxEvent[] =>
  Array.from({ length: to - from + 1 }, (_, n) => ({
    seq: from + n,
    ts: '2026-01-01T00:00:00Z',
    session: 's1',
    type,
    payload: type === 'raw' ? { agent: 'claude', data: {} } : { text: '' },
  }));

const opened = () => {
  const { i } = storeInternals();
  const log = createSessionLog('s1');
  const cached = { facts: sessionFacts.empty(), tail: [] };
  logWindow.add(i, log, cached, { thinking: null, context: null, changes: 0 });
  const events = (): readonly FluxEvent[] => i.state.logs['s1']?.events ?? [];
  return {
    i,
    log,
    events,
    ends: (): (number | undefined)[] => [events()[0]?.seq, events().at(-1)?.seq],
    // One live event at a time, as the box sends them.
    live: (list: FluxEvent[]): number =>
      Math.max(
        ...list.map((event) => {
          log.receive(event);
          logWindow.publish(i, log);
          return events().length;
        }),
      ),
    // A sync's pages, then what it ends with.
    sync: (list: FluxEvent[]): number => {
      let held = 0;
      for (let n = 0; n < list.length; n += 500) {
        log.applyPage(list.slice(n, n + 500));
        logWindow.stage(i, log);
        held = Math.max(held, i.logs.get('s1')?.staged.events.length ?? 0);
      }
      logWindow.publish(i, log);
      return held;
    },
  };
};

test('a log growing live holds its newest events, never more than the bound', () => {
  const { live, ends, events } = opened();
  expect(live(run(1, 9000))).toBe(size + slack);
  expect(ends()[1]).toBe(9000);
  expect(events().length).toBeGreaterThanOrEqual(size);
});

test('a long sync holds no more than its bound on the way, and the window after', () => {
  const { sync, ends, events, i } = opened();
  expect(sync(run(1, 40_000, 'raw'))).toBeLessThanOrEqual(most + slack);
  expect(events()).toHaveLength(size);
  expect(ends()).toEqual([40_000 - size + 1, 40_000]);
  expect(i.logs.get('s1')?.staged.events).toHaveLength(0);
});

test('a sync shows once, when it is through, its facts with it', () => {
  const { log, i, events } = opened();
  log.applyPage(run(1, 500));
  logWindow.stage(i, log);
  expect(events()).toHaveLength(0);
  expect(i.state.logs['s1']?.facts.list).toHaveLength(0);
  log.applyPage(run(501, 3000));
  logWindow.publish(i, log);
  expect(i.state.logs['s1']?.facts.list).toHaveLength(3000);
  expect(i.state.logs['s1']?.facts.lastSeq).toBe(3000);
});

test('what the screen needs is kept, and goes once it does not', () => {
  const { live, sync, ends, i } = opened();
  live(run(1, 1000));
  logWindow.hold(i, 's1', 900);
  live(run(1001, 6000));
  sync(run(6001, 9000));
  const [first] = ends();
  expect(first).toBeLessThanOrEqual(900);
  expect(first).toBeGreaterThanOrEqual(900 - slack);
  logWindow.hold(i, 's1', 8900);
  expect(ends()).toEqual([9000 - size + 1, 9000]);
});

// More than a sync keeps landed while the operator was scrolled up: a gap must never show as if
// the rows followed on.
test('a sync too long to join on opens the window at the end', () => {
  const { live, sync, ends, i } = opened();
  live(run(1, 1000));
  logWindow.hold(i, 's1', 900);
  sync(run(1001, 30_000));
  expect(ends()).toEqual([30_000 - size + 1, 30_000]);
});

test('the view holds the events themselves, not proxies over them, and grows in place', () => {
  const { live, events } = opened();
  const [first] = run(1, 1);
  live([first as FluxEvent]);
  const before = events();
  expect(toRaw(before[0])).toBe(first);
  expect(isReactive(before[0])).toBe(false);
  live(run(2, 3));
  expect(events()).toBe(before);
});
