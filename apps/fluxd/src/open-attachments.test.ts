import type { Attachment } from '@flux/protocol';
import { expect, onTestFinished, test, vi } from 'vitest';

import { type AFile, aFile, putFile } from '../test/a-file.ts';
import { answersWorld } from '../test/answers-world.ts';
import { drafts } from '../test/drafts.ts';
import { filesIn } from '../test/files-in.ts';
import { tempFolder } from '../test/temp-folder.ts';
import type { LogStore } from './log/log-store.ts';
import { openAttachments } from './open-attachments.ts';

const day = 24 * 60 * 60 * 1000;
// Than any file that was made during a test.
const muchLater = 8e15;
const file = (): AFile => aFile('abc', 'private name');
const message = ({ named }: AFile): { text: string; attachments: Attachment[] } => ({
  text: 'Look.',
  attachments: [named],
});

// Which of these are left once the box is started a day after they came.
const left = async (
  files: readonly AFile[],
  store: LogStore,
  session = 'nobody',
  given: readonly AFile[] = [],
): Promise<boolean[]> => {
  const folder = await tempFolder();
  const before = filesIn(folder);
  for (const one of files) putFile(before, one);
  before.take(
    session,
    given.map(({ named }) => named),
  );
  const { attachments, close } = openAttachments(folder, {
    store,
    now: () => muchLater,
    warn: () => {},
  });
  onTestFinished(close);
  return files.map(({ named }) => attachments.path(named) !== undefined);
};

test('files stay for as long as the session whose agent has them, and go with it', async () => {
  const { store, session, append } = await answersWorld();
  const one = file();
  expect(await left([one, file()], store, session, [one])).toEqual([true, false]);
  append({ kind: 'session.deleted', session, body: { deleted: true } });
  // It can be brought back until it is erased.
  expect(await left([one], store, session, [one])).toEqual([true]);
  const erased = { ...store, toErase: () => [session] };
  expect(await left([one], erased, session, [one])).toEqual([false]);
});

test('files that a message waits with stay, however long it waits', async () => {
  const { store, session, append } = await answersWorld();
  const [queued, removed, sent, opening, edited] = [file(), file(), file(), file(), file()];
  append(
    drafts.queued(session, 'one', { message: message(queued) }),
    drafts.queued(session, 'two', { message: message(removed) }),
    drafts.queued(session, 'two', { status: 'removed', message: null }),
  );
  const command = { by: `app:${'an-app'.padEnd(22, '_')}`, until: 9e12, to: session };
  const asked = {
    'session.send': { message: message(sent), mode: 'queue' },
    'session.open': { agent: 'claude', title: 'a', message: message(opening) },
    'queue.edit': { message: 'one', edited: message(edited) },
  };
  for (const [name, args] of Object.entries(asked)) {
    append({ kind: 'command', body: { ...command, id: crypto.randomUUID(), name, args } });
  }
  expect(await left([queued, removed, sent, opening, edited], store)).toEqual([
    true,
    false,
    true,
    true,
    true,
  ]);
});

test('it looks again every few hours, until it is closed', async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { store } = await answersWorld();
  const warn = vi.fn<(sentence: string) => void>();
  let time = 1000;
  const pass = async (more: number): Promise<void> => {
    time += more;
    await vi.advanceTimersByTimeAsync(more);
  };
  const { attachments, close } = openAttachments(await tempFolder(), {
    store,
    now: () => time,
    warn,
  });
  const [one, two] = [file(), file()];
  putFile(attachments, one);
  await pass(day - 1000);
  expect(attachments.path(one.named)).toBeDefined();
  await pass(day / 4);
  expect(attachments.path(one.named)).toBeUndefined();
  putFile(attachments, two);
  close();
  await pass(day * 2);
  expect(attachments.path(two.named)).toBeDefined();
  expect(warn).not.toHaveBeenCalled();
});

test('if the log cannot be read nothing is deleted, and nothing private is said', async () => {
  const { store } = await answersWorld();
  const folder = await tempFolder();
  const one = file();
  putFile(filesIn(folder), one);
  const said: string[] = [];
  const { attachments, close } = openAttachments(folder, {
    store: {
      ...store,
      toErase: () => {
        throw new TypeError('private name');
      },
    },
    now: () => muchLater,
    warn: (sentence) => {
      said.push(sentence);
    },
  });
  onTestFinished(close);
  expect(attachments.path(one.named)).toBeDefined();
  expect(said).toHaveLength(1);
  expect(said[0]).not.toContain('private name');
});
