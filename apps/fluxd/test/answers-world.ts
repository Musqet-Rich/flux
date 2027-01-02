import { join } from 'node:path';
import { onTestFinished } from 'vitest';

import { Answers } from '../src/answers/answers.ts';
import type { Draft, LogStore } from '../src/log/log-store.ts';
import { logStore } from '../src/log/log-store.ts';
import type { Box } from '../src/open-box.ts';
import { openBox } from '../src/open-box.ts';
import type { Repos } from '../src/repos/open-repos.ts';
import { besideLog } from './beside-log.ts';
import type { HandApp, HandLine } from './hand-app.ts';
import { handApp } from './hand-app.ts';
import { noRepos } from './no-repos.ts';
import { tempFolder } from './temp-folder.ts';

export interface AnswersWorld {
  box: Omit<Box, 'log'>;
  store: LogStore;
  // The file of its log.
  file: string;
  answers: Answers;
  attachments: ReturnType<typeof besideLog>['attachments'];
  accountWishes: ReturnType<typeof besideLog>['accountWishes'];
  // What is known of the other boxes.
  others: ReturnType<typeof besideLog>['others'];
  warnings: string[];
  // A session that was opened here.
  session: string;
  app: (options?: HandLine) => HandApp;
  // An app that has said hello.
  greeted: () => HandApp;
  append: (...drafts: Draft[]) => void;
  setTime: (time: number) => void;
}

// Its log goes by the clock of the test too.
const testBox = async (
  now: () => number,
): Promise<
  Pick<AnswersWorld, 'box' | 'store' | 'file'> & { beside: ReturnType<typeof besideLog> }
> => {
  const folder = await tempFolder();
  const box = await openBox(folder, now);
  const isFull = (id: string): boolean => box.members.isFull(id);
  const file = join(folder, 'clocked.db');
  const store = logStore({ file, box: box.id, version: '3.0.0', isFull, now });
  box.members.watch(store.membersChanged);
  onTestFinished(() => {
    store.close();
    box.close();
  });
  return { box, store, file, beside: besideLog(folder, now) };
};

// A box with a real log and a real list of members, and what answers its apps.
export const answersWorld = async (repos: Partial<Repos> = {}): Promise<AnswersWorld> => {
  let time = 1_000_000;
  const now = (): number => time;
  const { box, store, file, beside } = await testBox(now);
  const warnings: string[] = [];
  const session = `${box.id}-one`;
  const append = (...drafts: Draft[]): void => {
    store.append(drafts);
  };
  const body = { agent: 'claude', title: 'A title', message: { text: 'Hello' } };
  append(
    { kind: 'box.info', body: { version: '3.0.0', features: ['x'] } },
    { kind: 'session.created', session, body },
  );
  const answers = new Answers({
    self: box.id,
    store,
    members: box.members,
    ...beside,
    repos: { ...noRepos, ...repos },
    now,
    version: '3.0.0',
    features: ['x'],
    warn: (sentence) => {
      warnings.push(sentence);
    },
  });
  const app: AnswersWorld['app'] = (options) => handApp(answers.serve, options);
  return {
    box,
    store,
    file,
    answers,
    attachments: beside.attachments,
    accountWishes: beside.accountWishes,
    others: beside.others,
    warnings,
    session,
    app,
    greeted: () => {
      const one = app();
      one.hello();
      return one;
    },
    append,
    setTime: (next) => {
      time = next;
    },
  };
};
