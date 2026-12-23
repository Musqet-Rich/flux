import { shallowReactive } from 'vue';

import { logCache } from './log-cache.ts';
import { sessionFacts } from './session-facts.ts';
import type { LogView, StoreInternals } from './store-state.ts';

// Which logs the store keeps (ADR 0064): the one on screen, and any still in use, by a sync or by
// a send that needs its comments. The rest are let go, their events and facts with them; the
// cache has both. What is only ever told live (the reply being streamed, the thinking indicator,
// the context reading) would be lost, so it is parked and kept up, for the session's return.

type Live = Pick<LogView, 'thinking' | 'context' | 'changes'>;

const release = (i: StoreInternals, session: string): void => {
  const open = i.logs.get(session);
  const view = i.state.logs[session];
  if (open !== undefined) logCache.flush(i, open);
  if (open !== undefined && view !== undefined) {
    const events = shallowReactive([]);
    i.parked.set(session, {
      log: open.log,
      view: { ...view, events, facts: sessionFacts.empty() },
    });
  }
  i.logs.delete(session);
  Reflect.deleteProperty(i.state.logs, session);
};

const settle = (i: StoreInternals): void => {
  // Until a screen has opened one there is nothing to make room for.
  if (i.screen === null) return;
  for (const session of i.logs.keys())
    if (session !== i.screen && !i.logUses.has(session)) release(i, session);
};

// Runs `run` with the session's log kept, whatever the screen moves on to meanwhile.
const using = async <T>(i: StoreInternals, session: string, run: () => Promise<T>): Promise<T> => {
  i.logUses.set(session, (i.logUses.get(session) ?? 0) + 1);
  try {
    return await run();
  } finally {
    const left = (i.logUses.get(session) ?? 1) - 1;
    if (left > 0) i.logUses.set(session, left);
    else i.logUses.delete(session);
    settle(i);
  }
};

// The live fields a session's new view starts with, taken out of the parked ones.
const unpark = (i: StoreInternals, session: string) => {
  const parked = i.parked.get(session);
  i.parked.delete(session);
  const live: Live = {
    thinking: parked?.view.thinking ?? null,
    context: parked?.view.context ?? null,
    changes: parked?.view.changes ?? 0,
  };
  return { live, partial: parked?.log.partial() };
};

export const logRelease: {
  settle: typeof settle;
  using: typeof using;
  unpark: typeof unpark;
} = { settle, using, unpark };
