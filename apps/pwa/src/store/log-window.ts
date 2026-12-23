import type { FluxEvent } from '@flux/protocol';
import { shallowReactive, toRaw } from 'vue';

import type { SessionLog } from '../client/create-session-log.ts';
import type { Cached } from './log-cache.ts';
import { logCache } from './log-cache.ts';
import { sessionFacts } from './session-facts.ts';
import type { LogView, OpenLog, StoreInternals } from './store-state.ts';

// What memory holds of a session's log (ADR 0064): its newest events, as the reactive array the
// screen's rows come from, and its facts. A day's session runs to hundreds of thousands of
// events with tool output under them, so the rest stays in the device's cache and on the box,
// read back a stretch at a time when the operator scrolls up to it (session-logs.ts).
//
// The window is the last `size` events, reaching further back only as far as the screen says it
// needs (`hold`), which is what keeps the rows an operator is reading from going under them. It
// is cut in steps of `slack`, since each cut makes the screen's folds start over.
//
// The array is shallow: the screen wants to know when the log grows, never when an event
// changes, since none ever does.

const size = 2000;
const slack = 512;
// The most a sync leaves waiting for the view, and the furthest back a screen at the end of its
// chat may hold (useSessionTimeline).
const most = 10_000;

const isOpen = (i: StoreInternals, log: SessionLog): OpenLog | null => {
  const open = i.logs.get(log.session);
  return open?.log === log ? open : null;
};

// The view with everything below `open.floor`, or the last `size`, taken off its front.
const cut = (open: OpenLog, view: LogView, added: readonly FluxEvent[] = []): void => {
  const held = toRaw(view.events);
  const first = held[0] ?? added[0];
  if (first === undefined) return;
  const last = first.seq + held.length + added.length - 1;
  const from = Math.min(last - size + 1, open.floor ?? last);
  // Gapless, so a seq is an index.
  const over = from - first.seq;
  if (over > slack) {
    view.events = shallowReactive([
      ...held.slice(over),
      ...added.slice(Math.max(0, over - held.length)),
    ]);
  } else if (added.length > 0) view.events.push(...added);
};

const show = (open: OpenLog, view: LogView, events: FluxEvent[]): void => {
  const last = view.events.at(-1)?.seq ?? 0;
  if (events[0]?.seq === last + 1) cut(open, view, events);
  // More came at once than was kept, so what was held no longer joins on: the screen opens at
  // the end of the log again.
  else view.events = shallowReactive(events.slice(-size));
};

// Puts away what the log has applied: into the cache, and beside the view until `publish`. Called
// for each page of a sync, so a long one never piles up.
const stage = (i: StoreInternals, log: SessionLog): void => {
  const events = log.take();
  const open = isOpen(i, log);
  if (open === null || events.length === 0) return;
  logCache.append(i, open, events);
  const { staged } = open;
  sessionFacts.take(staged.facts, events);
  staged.events.push(...events);
  if (staged.events.length > most + slack) staged.events = staged.events.slice(-most);
};

// Brings the view up to the log in one step, so a long sync does not play the session back.
const publish = (i: StoreInternals, log: SessionLog): void => {
  stage(i, log);
  const open = isOpen(i, log);
  const view = i.state.logs[log.session];
  if (open === null || view === undefined) return;
  const { events, facts } = open.staged;
  if (events.length > 0) {
    open.staged = { events: [], facts: sessionFacts.empty(log.lastSeq()) };
    // The facts first: a row on screen never lacks what its folds say of it.
    sessionFacts.merge(view.facts, facts);
    show(open, view, events);
    logCache.queueWrite(i, open);
  }
  view.streaming = log.streaming();
  view.lastSeq = log.lastSeq();
};

// Makes the log and its view from what the cache had.
const add = (
  i: StoreInternals,
  log: SessionLog,
  { facts, tail }: Cached,
  live: Pick<LogView, 'thinking' | 'context' | 'changes'>,
): void => {
  i.logs.set(log.session, {
    log,
    staged: { events: [], facts: sessionFacts.empty(log.lastSeq()) },
    floor: null,
    ...logCache.attach(i, tail),
  });
  i.state.logs[log.session] = {
    events: shallowReactive(tail),
    facts,
    streaming: log.streaming(),
    lastSeq: log.lastSeq(),
    ...live,
  };
};

// The oldest event the screen needs kept, null for none in particular.
const hold = (i: StoreInternals, session: string, floor: number | null): void => {
  const open = i.logs.get(session);
  const view = i.state.logs[session];
  if (open === undefined || view === undefined) return;
  open.floor = floor;
  cut(open, view);
};

export const logWindow: {
  size: number;
  slack: number;
  most: number;
  stage: typeof stage;
  publish: typeof publish;
  add: typeof add;
  hold: typeof hold;
} = { size, slack, most, stage, publish, add, hold };
