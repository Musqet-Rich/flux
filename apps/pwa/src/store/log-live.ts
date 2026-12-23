import type { Ephemeral, FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { Receipt, SessionLog } from '../client/create-session-log.ts';
import { logRelease } from './log-release.ts';
import { logWindow } from './log-window.ts';
import type { LogView, StoreInternals } from './store-state.ts';

// What the connection does to a session's log and view, for box-link.ts: a sync's pages and the
// live frames. A session whose log was let
// go (log-release.ts) has its small live fields kept up here too, its events passed over.

const viewOf = (i: StoreInternals, session: string): LogView | undefined =>
  i.state.logs[session] ?? i.parked.get(session)?.view;

// Runs a sync of the log, kept until it is through. What came before a failure is the device's
// all the same.
const sync = (
  i: StoreInternals,
  log: SessionLog,
  pull: (log: SessionLog) => Promise<void>,
): Promise<void> =>
  logRelease.using(i, log.session, async () => {
    try {
      await pull(log);
    } finally {
      logWindow.publish(i, log);
    }
  });

// A turn that ends mid-thought (interrupt, crash) never sends the block's stop.
const endsTurn = (event: FluxEvent): boolean =>
  fluxEvent.isKnown(event) && event.type === 'session.state' && event.payload.state !== 'running';

// Applies an event to its session's log; `gap` asks for a sync.
const onEvent = (i: StoreInternals, event: FluxEvent): Receipt => {
  const view = viewOf(i, event.session);
  if (view !== undefined && endsTurn(event)) view.thinking = null;
  i.parked.get(event.session)?.log.pass(event);
  const open = i.logs.get(event.session);
  if (open === undefined) return 'stale';
  const receipt = open.log.receive(event);
  if (receipt === 'applied') logWindow.publish(i, open.log);
  return receipt;
};

// Signals about a session that are shown, not logged (protocol.md § 6). Text arriving ends
// the thinking indicator even without the block's stop, since the reply is what it was for.
const onNotice = (view: LogView, data: Ephemeral): void => {
  if (data.type === 'agent.thinking') {
    view.thinking = data.active
      ? { estimatedTokens: data.estimatedTokens ?? view.thinking?.estimatedTokens ?? null }
      : null;
  } else if (data.type === 'agent.context') {
    view.context = { tokens: data.tokens, window: data.window ?? null };
  } else if (data.type === 'vcs.changed') {
    view.changes += 1;
  } else if (data.type === 'delta' && data.text !== '') {
    view.thinking = null;
  }
};

const onSignal = (i: StoreInternals, session: string, data: Ephemeral): void => {
  const log = i.logs.get(session)?.log ?? i.parked.get(session)?.log;
  const view = viewOf(i, session);
  if (log === undefined || view === undefined) return;
  log.delta(data);
  view.streaming = log.streaming();
  onNotice(view, data);
};

export const logLive: {
  viewOf: typeof viewOf;
  sync: typeof sync;
  landed: typeof logWindow.stage;
  onEvent: typeof onEvent;
  onSignal: typeof onSignal;
} = { viewOf, sync, landed: logWindow.stage, onEvent, onSignal };
