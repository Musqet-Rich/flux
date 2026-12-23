import type { Ephemeral, FluxEvent } from '@flux/protocol';

// Where one session's log has got to on the device (architecture.md § Sync model): events are
// applied in seq order, gapless; an event out of order is a signal to sync, never applied. It
// holds none of them: what has been applied waits only until it is taken (store/log-window.ts
// shows the newest, store/log-cache.ts writes them all). Deltas are display hints for the
// assistant message that will take `forSeq`.

export type Receipt = 'applied' | 'stale' | 'gap';

// The assistant text streamed so far for the message that will take `forSeq`.
export interface Partial {
  forSeq: number;
  text: string;
}

export interface SessionLog {
  session: string;
  lastSeq: () => number;
  // The assistant text streamed so far for the next message, empty once it lands.
  streaming: () => string;
  partial: () => Partial;
  receive: (event: FluxEvent) => Receipt;
  // Applies a page from events.sync; events already applied are skipped.
  applyPage: (events: FluxEvent[]) => void;
  delta: (data: Ephemeral) => void;
  // The events applied since they were last taken, in order.
  take: () => FluxEvent[];
  // Moves past an event nobody will take, for a log that is no longer open.
  pass: (event: FluxEvent) => void;
}

const nothing: Partial = Object.freeze({ forSeq: 0, text: '' });

// `lastSeq` is the last event the device already has, `partial` a reply it was in the middle of.
export const createSessionLog = (
  session: string,
  lastSeq = 0,
  partial: Partial = nothing,
): SessionLog => {
  let applied: FluxEvent[] = [];
  let last = lastSeq;
  let streaming = partial.forSeq > lastSeq ? partial : nothing;
  const pass = (event: FluxEvent): void => {
    if (event.session !== session || event.seq <= last) return;
    last = event.seq;
    if (event.seq >= streaming.forSeq) streaming = nothing;
  };
  const push = (event: FluxEvent): void => {
    pass(event);
    applied.push(event);
  };
  return {
    session,
    lastSeq: () => last,
    streaming: () => streaming.text,
    partial: () => streaming,
    receive: (event) => {
      if (event.session !== session) return 'stale';
      if (event.seq <= last) return 'stale';
      if (event.seq !== last + 1) return 'gap';
      push(event);
      return 'applied';
    },
    applyPage: (page) => {
      for (const event of page) {
        if (event.session === session && event.seq === last + 1) push(event);
      }
    },
    delta: (data) => {
      if (data.type !== 'delta' || data.session !== session || data.forSeq <= last) return;
      streaming =
        data.forSeq === streaming.forSeq
          ? { forSeq: data.forSeq, text: streaming.text + data.text }
          : { forSeq: data.forSeq, text: data.text };
    },
    take: () => {
      const taken = applied;
      applied = [];
      return taken;
    },
    pass,
  };
};
