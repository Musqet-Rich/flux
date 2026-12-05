// Pending `flux_ask` questions (architecture.md § Flux tools). The MCP tool blocks on `ask`
// until the operator answers from a device, a manager answers with `flux_session_answer`
// (ADR 0042 § 9), or the timeout fires; either way exactly one answer is delivered, the first, and
// the caller is told which. `close` is the daemon stopping: every pending ask settles as aborted,
// so its card closes and the agent is free to be shut down (ADR 0017).

export interface Answer {
  answer: string;
  by: 'device' | 'timeout' | 'aborted';
  // The manager session that answered; `by` is `device` then (protocol.md § 5).
  manager?: string;
}

// What a pending ask is about: the session that asked and its question, so a manager can be shown
// a session's open asks and an answer can be checked against the session it names.
export interface OpenAsk {
  askId: string;
  session: string;
  question: string;
  options?: string[];
}

export interface AskRegistry {
  // `signal` is the asking connection: when it goes away (the agent was interrupted mid-ask),
  // the ask settles as aborted so the operator's card closes.
  ask: (open: OpenAsk, timeoutMs: number, signal?: AbortSignal) => Promise<Answer>;
  // False when no such ask is pending: it was never asked, or it is already settled.
  answer: (askId: string, answer: string, manager?: string) => boolean;
  // Settles one ask as aborted (the agent is being closed on purpose); false if none was pending.
  abort: (askId: string) => boolean;
  pending: () => string[];
  // The pending ask with this id, if there is one.
  lookup: (askId: string) => OpenAsk | undefined;
  // The pending asks of one session, oldest first.
  openFor: (session: string) => OpenAsk[];
  close: () => void;
}

interface Pending {
  open: OpenAsk;
  resolve: (answer: Answer) => void;
  timer: ReturnType<typeof setTimeout>;
}

export const createAskRegistry = (): AskRegistry => {
  const pending = new Map<string, Pending>();

  const settle = (askId: string, answer: Answer): boolean => {
    const entry = pending.get(askId);
    if (entry === undefined) return false;
    clearTimeout(entry.timer);
    pending.delete(askId);
    entry.resolve(answer);
    return true;
  };

  return {
    ask: (open, timeoutMs, signal) =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          settle(open.askId, { answer: '', by: 'timeout' });
        }, timeoutMs);
        pending.set(open.askId, { open, resolve, timer });
        // A connection already gone never fires `abort`, so its ask settles here instead of
        // waiting out the timeout, whatever the caller awaited before asking.
        if (signal?.aborted === true) {
          settle(open.askId, { answer: '', by: 'aborted' });
          return;
        }
        signal?.addEventListener(
          'abort',
          () => {
            settle(open.askId, { answer: '', by: 'aborted' });
          },
          { once: true },
        );
      }),
    answer: (askId, answer, manager) =>
      settle(askId, { answer, by: 'device', ...(manager === undefined ? {} : { manager }) }),
    abort: (askId) => settle(askId, { answer: '', by: 'aborted' }),
    pending: () => [...pending.keys()],
    lookup: (askId) => pending.get(askId)?.open,
    // A Map iterates in insertion order, so the oldest ask comes first.
    openFor: (session) =>
      [...pending.values()].map((p) => p.open).filter((open) => open.session === session),
    close: () => {
      // Deleting during iteration is safe for a Map: removed keys are simply not visited.
      for (const askId of pending.keys()) settle(askId, { answer: '', by: 'aborted' });
    },
  };
};
