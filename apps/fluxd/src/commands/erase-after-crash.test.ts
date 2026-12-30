// @full-writes
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { BOX, boxLog } from '../../test/box-log.ts';
import { deletedSession as sample } from '../../test/deleted-session.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { Details } from '../details/details.ts';
import { logStore } from '../log/log-store.ts';

const program = join(import.meta.dirname, '../../test/erase-until-killed.ts');
const [gone, stays] = [sample.of(1), sample.of(2)];
const second = sample.uuid(3);

// A box with one session that is to be erased, and one that is not. Both have histories and details.
const folderWithBoth = async (onFinished = onTestFinished): Promise<string> => {
  const folder = await tempFolder(onFinished);
  const { store } = boxLog(folder, () => sample.deletedAt);
  store.append([...sample.entries(gone, second), ...sample.entries(stays, sample.uuid(4))]);
  // What its agent gave the person is the person's.
  const given = {
    id: 'f',
    turn: 't',
    name: 'report.md',
    size: 1,
    path: 'report.md',
    version: 'one',
  };
  store.append([{ kind: 'msg.file', session: gone, term: 1, body: given }]);
  await mkdir(join(folder, 'files'));
  await writeFile(join(folder, 'files', 'report.md'), '#');
  store.append([sample.mark(gone, true)]);
  store.close();
  await Promise.all([1, 2, 3, 4].map((at) => sample.putHistory(folder, sample.uuid(at))));
  const details = new Details(join(folder, 'details.db'), () => {});
  for (const session of [gone, stays]) {
    for (const at of Array.from({ length: 12 }).keys()) {
      const id = `${session.slice(-1)}-${String(at)}`;
      details.started({ session, turn: 't', id, name: 'Bash', title: '', input: 'x' });
    }
  }
  details.close();
  return folder;
};

// Until it is killed there.
const runUntil = async (folder: string, step: string): Promise<void> => {
  const child = spawn(process.execPath, [program, folder, step], { stdio: 'inherit' });
  await once(child, 'exit');
  expect(child.signalCode).toBe('SIGKILL');
};

interface Left {
  // Of the session that is erased.
  readonly toErase: readonly string[];
  readonly created: readonly (string | undefined)[];
  readonly details: readonly string[];
  readonly histories: readonly string[];
  // In the folder that all sessions share.
  readonly shared: readonly string[];
}

const leftIn = async (folder: string): Promise<Left> => {
  const store = logStore({
    file: join(folder, 'log.db'),
    box: BOX,
    version: '3.0.0',
    isFull: () => true,
    now: () => sample.due,
  });
  const [toErase, created] = [store.toErase(), store.values('session.created')];
  store.close();
  const details = new Details(join(folder, 'details.db'), () => {});
  const sessions = details.sessions();
  details.close();
  const histories = await readdir(join(folder, '.claude', 'projects', 'a'));
  return {
    toErase,
    created: created.map(({ session }) => session),
    details: sessions,
    histories: histories.toSorted(),
    shared: await readdir(join(folder, 'files')),
  };
};

const files = (...all: readonly number[]): string[] =>
  all.flatMap((at) => [sample.uuid(at), `${sample.uuid(at)}.jsonl`]);

// Each run is a program of its own, so they go side by side.
test.concurrent.for(['some details', 'details', 'one history', 'histories'])(
  'killed after "%s", the next fluxd erases the rest, and nothing of another session',
  { timeout: 60_000 },
  async (step, context) => {
    const folder = await folderWithBoth(context.onTestFinished);
    await runUntil(folder, step);
    expect(await leftIn(folder)).toMatchObject({ toErase: [gone], created: [gone, stays] });
    // To the end, and killed right after it.
    await runUntil(folder, 'log');
    expect(await leftIn(folder)).toEqual({
      toErase: [],
      created: [stays],
      details: [stays],
      histories: files(2, 4),
      shared: ['report.md'],
    });
  },
);
