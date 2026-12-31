import type { KnownEntry } from '@flux/protocol';

interface Session {
  isStopped: boolean;
  // How its last turn ended.
  how: string | undefined;
}

export interface Dropped {
  // Left out as the context was cleared.
  readonly cleared: string[];
  // Where the operator's message went in place of it.
  readonly replaced: string[];
  // By a Stop that came before its agent had it.
  readonly stopped: string[];
}

const sessionOf = (one: KnownEntry): string =>
  (one.kind === 'command' ? one.body.to : one.session) ?? '';

const isClear = (one: KnownEntry | undefined): boolean =>
  one?.kind === 'note' && one.body.history !== undefined && one.body.text.includes('is left out');

const isWord = (one: KnownEntry | undefined): boolean =>
  one?.kind === 'command' && one.body.name === 'session.send' && one.body.by.startsWith('app:');

// A Stop of what is gone already stops nothing.
const isStop = (one: KnownEntry): boolean =>
  one.kind === 'command' &&
  one.body.name === 'session.stop' &&
  !JSON.stringify(one.body.args).includes('"gone"');

const isGoOn = (one: KnownEntry): boolean =>
  one.kind === 'command' && ['session.send', 'session.continue'].includes(one.body.name);

// The messages that were dropped before their agent had them, by what the design lets drop them, and in that
// session alone. One that is in none of these was lost.
export const trialDropped = (entries: readonly KnownEntry[]): Dropped => {
  const dropped: Dropped = { cleared: [], replaced: [], stopped: [] };
  const all = new Map<string, Session>();
  let cause: KnownEntry | undefined;
  for (const one of entries) {
    const session = sessionOf(one);
    const now = all.get(session) ?? { isStopped: false, how: undefined };
    all.set(session, now);
    if (one.kind === 'queue' && one.body.status === 'removed') {
      const isHere = cause !== undefined && sessionOf(cause) === session;
      if (isHere && isClear(cause)) dropped.cleared.push(one.body.id);
      // After a crash the agent has yet to hear of its work, so there no message goes in place of that.
      if (isHere && isWord(cause) && now.how === 'out') dropped.replaced.push(one.body.id);
      if (now.isStopped) dropped.stopped.push(one.body.id);
      continue;
    }
    cause = one;
    if (isStop(one)) now.isStopped = true;
    if (isGoOn(one)) now.isStopped = false;
    if (one.kind === 'turn.ended') now.how = one.body.how;
  }
  return dropped;
};
