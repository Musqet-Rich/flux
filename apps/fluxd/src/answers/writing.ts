import type { FrameError, Requests } from '@flux/protocol';
import { branchName, repoName } from '@flux/protocol';

import { changeValue } from '../commands/change-value.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import { EntryRefusedError } from '../log/entry-refused-error.ts';
import type { Answered, Methods, ReadsFrom } from './reading.ts';
import { refusal as no } from './refusal.ts';

export interface Asker {
  // The id of the app.
  app: string;
  // Gives it entries now, before the answer.
  show: (entries: string[]) => void;
}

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

const fieldsOf = (value: unknown): Partial<Record<string, unknown>> =>
  typeof value === 'object' && value !== null ? { ...value } : {};

// A repo goes by its name. The address of one can hold a password or a token, and what is in the log
// is on every box for good (4-session-life, 2.1).
// It may also have been put in the wrong field. A text that is no name of a repo or a branch, and no
// full path, is good for nothing there.
const mayHoldAddress = (args: unknown): boolean => {
  const { repo, branch } = fieldsOf(args);
  const { remote, folder } = fieldsOf(repo);
  return (
    (typeof remote === 'string' && !repoName.isName(remote)) ||
    (typeof folder === 'string' && !folder.startsWith('/')) ||
    (typeof branch === 'string' && !branchName.isName(branch))
  );
};

// Takes a command into the log, whoever is to act on it (2-messages-versions, 3.2). One that came
// before is not written again. Whoever sends it again may have missed the result, so it comes once
// more, and before the answer.
const accept = (
  { store }: ReadsFrom,
  { app, show }: Asker,
  { id, to, name, args, needs, until }: Requests['command.send']['params'],
): Answered<'command.send'> | { error: FrameError } => {
  if (name === 'session.open' && mayHoldAddress(args)) {
    return no(
      'bad_request',
      'a repo is named by its host and path or its folder, and a branch by a name that git allows',
    );
  }
  const result = store.results(id).at(-1);
  if (result !== undefined) show([result.text]);
  else if (store.command(id) === undefined) {
    // Who it is by is what this box knows, and never what the app says.
    const by = `app:${app}`;
    store.append([{ kind: 'command', body: { id, to, name, args, needs, until, by } }]);
  }
  return { parts: [{}] };
};

const whyNot = {
  not_allowed: 'An app may not change this.',
  not_found: 'there is no such session',
  newer: 'this value has changed since',
};

// Changes a value, if this app may and saw the one in force (2-messages-versions, 3.3).
const change = (
  { store, now }: ReadsFrom,
  { app }: Asker,
  params: Requests['value.set']['params'],
): Answered<'value.set'> => {
  const verdict = changeValue({ log: store, now }, params, `app:${app}`);
  if ('stamp' in verdict) return { parts: [{ stamp: verdict.stamp }] };
  if ('refused' in verdict) {
    const { refused, ...more } = verdict;
    return { error: { code: refused, text: whyNot[refused], ...more } };
  }
  const { kind, session } = params;
  const [entry] = store.append([
    { kind, body: verdict.body, ...(session !== undefined && { session }) },
  ]);
  return entry === undefined
    ? no('failed', 'nothing was written')
    : { parts: [{ stamp: entry.stamp }] };
};

const put = (
  { attachments }: ReadsFrom,
  { app }: Asker,
  params: Requests['attachment.put']['params'],
): Answered<'attachment.put'> => {
  const taken = attachments.put(app, params);
  return 'error' in taken ? taken : { parts: [taken] };
};

// What an app can have this box write.
export const writing = (from: ReadsFrom, asker: Asker): Methods => ({
  'command.send': (params) => written(() => accept(from, asker, params)),
  'attachment.put': (params) => written(() => put(from, asker, params)),
  'value.set': (params) => written(() => change(from, asker, params)),
});
