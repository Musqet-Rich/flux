import type { FrameError, Requests } from '@flux/protocol';

import { DiskFullError } from '../log/disk-full-error.ts';
import { EntryRefusedError } from '../log/entry-refused-error.ts';
import { setValue } from './set-value.ts';
import type { Answered, Methods, ReadsFrom } from './reading.ts';

export interface Asker {
  // The id of the app.
  app: string;
  // Gives it entries now, before the answer.
  show: (entries: string[]) => void;
}

const no = (code: string, text: string): { error: FrameError } => ({ error: { code, text } });

// What cannot be stored was not done, and the app hears why.
const written = <A extends object>(write: () => A): A | { error: FrameError } => {
  try {
    return write();
  } catch (error) {
    if (error instanceof DiskFullError) return no('disk_full', 'the disk of this box is full');
    if (error instanceof EntryRefusedError) return no('bad_request', 'this cannot be stored');
    throw error;
  }
};

// Takes a command into the log, whoever is to act on it (2-messages-versions, 3.2). One that came
// before is not written again. Whoever sends it again may have missed the result, so it comes once
// more, and before the answer.
const accept = (
  { store }: ReadsFrom,
  { app, show }: Asker,
  { id, to, name, args, needs, until }: Requests['command.send']['params'],
): Answered<'command.send'> => {
  const result = store.results(id).at(-1);
  if (result !== undefined) show([result.text]);
  else if (store.command(id) === undefined) {
    // Who it is by is what this box knows, and never what the app says.
    const by = `app:${app}`;
    store.append([{ kind: 'command', body: { id, to, name, args, needs, until, by } }]);
  }
  return { parts: [{}] };
};

// What an app can have this box write.
export const writing = (from: ReadsFrom, asker: Asker): Methods => ({
  'command.send': (params) => written(() => accept(from, asker, params)),
  'value.set': (params) => written(() => setValue(from, params)),
});
