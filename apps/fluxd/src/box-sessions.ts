import { ids } from '@flux/protocol';
import { randomUUID } from 'node:crypto';

import type { CommandParts } from './commands/may-do.ts';
import { runSessions } from './commands/run-sessions.ts';
import { DiskFullError } from './log/disk-full-error.ts';
import type { LogStore } from './log/log-store.ts';
import type { Members } from './members/members.ts';
import type { LogReads } from './session/log-reads.ts';

export interface BoxSessionsOptions extends Pick<
  CommandParts,
  'agents' | 'signIn' | 'reposFolder' | 'features' | 'live' | 'now'
> {
  // This box.
  self: string;
  store: LogStore;
  members: Members;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

const readsOf = (store: LogStore): LogReads => {
  const hasResult = (id: string): boolean => store.results(id).length > 0;
  return {
    hasResult,
    // One that has `started` was begun before fluxd ended, and must not be done a second time.
    openCommands: () => store.openCommands().filter(({ body }) => !hasResult(body.id)),
    queue: (session) => store.queue(session).map(({ body }) => body),
  };
};

const app = 'app:';

// 2-messages-versions, 3.2 step 4. An app that nobody here knows may have been let in at the box
// that took the command, and its record is on the way.
const fromMember =
  (self: string, members: Members): CommandParts['isFromMember'] =>
  ({ log, body: { by } }) => {
    const box = ids.boxOf(log);
    // A limited one writes no commands that count.
    if (box !== self && members.standing(box) !== 'served') return false;
    return (
      !by.startsWith(app) || ['served', 'stranger'].includes(members.standing(by.slice(app.length)))
    );
  };

// Never what an error says, as that can have in it what is in the log.
const full = 'the disk is full. What the sessions of this box do next waits until there is room.';
const sentenceOf = (error: unknown): string =>
  error instanceof DiskFullError
    ? full
    : 'a step of a session went wrong and was not done. It is tried again when something new comes.';

// The one place where the sessions of this box are started and ended. Gives what ends them, and
// resolves when their agents are gone.
export const boxSessions = (options: BoxSessionsOptions): (() => Promise<void>) => {
  const { self, store, members, warn, ...parts } = options;
  // Every new entry has them look again, and once is enough.
  const said = new Set<string>();
  const trouble = (error: unknown): void => {
    const sentence = sentenceOf(error);
    if (!said.has(sentence)) warn(sentence);
    said.add(sentence);
  };
  const running = runSessions({
    ...parts,
    box: self,
    log: store,
    reads: readsOf(store),
    isFromMember: fromMember(self, members),
    trouble,
    newId: randomUUID,
  });
  let isDue = false;
  // Later, as whoever wrote is in the middle of a step, and once for all that is written in it.
  const look = (): void => {
    if (isDue) return;
    isDue = true;
    queueMicrotask(() => {
      isDue = false;
      try {
        running.look();
      } catch (error) {
        trouble(error);
      }
    });
  };
  const unwatch = store.watch(() => {
    // There was room.
    said.delete(full);
    look();
  });
  // Somebody who was in doubt may be believed now.
  members.watch(look);
  look();
  return async () => {
    unwatch();
    await running.close();
  };
};
