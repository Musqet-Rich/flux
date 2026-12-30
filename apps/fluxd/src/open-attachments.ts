import type { Message } from '@flux/protocol';
import { commands } from '@flux/protocol';
import { join } from 'node:path';

import { Attachments, type AttachmentsOptions } from './attachments/attachments.ts';
import type { LogStore } from './log/log-store.ts';

export interface BoxAttachments {
  attachments: Attachments;
  close: () => void;
}

interface Options extends Omit<AttachmentsOptions, 'folder'> {
  store: LogStore;
}

// Oftener than daily, as a laptop that sleeps does not count the time.
const between = 6 * 60 * 60 * 1000;

// Of commands that this box has not acted on yet.
const asked = (store: LogStore): (Message | undefined)[] =>
  store.openCommands().map(({ body: { name, args } }) => {
    if (name === 'session.open' && commands.understands(name, args)) return args.message;
    if (name === 'session.send' && commands.understands(name, args)) return args.message;
    return name === 'queue.edit' && commands.understands(name, args) ? args.edited : undefined;
  });

const waiting = (store: LogStore): ReadonlySet<string> => {
  const queued = store.values('queue').map(({ body }) => body.message ?? undefined);
  const files = [...queued, ...asked(store)].flatMap((message) => message?.attachments ?? []);
  return new Set(files.map(({ id }) => id));
};

// The files that came with messages, beside the log, which says for how long each is kept.
export const openAttachments = (folder: string, { store, now, warn }: Options): BoxAttachments => {
  const attachments = new Attachments({ folder: join(folder, 'attachments'), now, warn });
  const sweep = (): void => {
    try {
      const erased = new Set(store.toErase());
      attachments.sweep({
        isHere: (session) =>
          !erased.has(session) && store.values('session.created', session).length > 0,
        waiting: () => waiting(store),
      });
    } catch {
      // Nothing of the error, which may name what is in the log.
      warn('old files of messages were not deleted. It is tried again in some hours.');
    }
  };
  sweep();
  const clock = setInterval(sweep, between);
  return {
    attachments,
    close: () => {
      clearInterval(clock);
    },
  };
};
