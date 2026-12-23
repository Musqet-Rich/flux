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
// read back a stretch at a time when the operator scrolls up to it (session-logs.ts). The screen
// keeps the rows it shows itself (composables/useRowWindow), so nothing here waits on it.
//
// The window is the last `size` events, cut in steps of `slack`. The array is shallow: the
// screen wants to know when the log grows, never when an event changes, since none ever does.

const size = 2000;
const slack = 512;
// The most a sync leaves waiting for the view.
const most = 10_000;

const isOpen = (i: StoreInternals, log: SessionLog): OpenLog | null => {
  const open = i.logs.get(log.session);
  return open?.log === log ? open : null;
};

// Adds the log's next events, and only then lets the oldest go, so a screen that watches the
// array sees every one that joins on.
const show = (view: LogView, events: FluxEvent[]): void => {
  const last = view.events.at(-1)?.seq ?? 0;
  if (events[0]?.seq === last + 1) view.events.push(...events);
  // More came at once than was kept, so what was held no longer joins on: the window starts
  // again at the end of the log.
  else view.events = shallowReactive(events);
  if (view.events.length > size + slack)
    view.events = shallowReactive(toRaw(view.events).slice(-size));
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
    show(view, events);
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

export const logWindow: {
  size: number;
  slack: number;
  most: number;
  stage: typeof stage;
  publish: typeof publish;
  add: typeof add;
} = { size, slack, most, stage, publish, add };
