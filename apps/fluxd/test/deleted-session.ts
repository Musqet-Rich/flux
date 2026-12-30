import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Draft } from '../src/log/log-store.ts';
import { BOX } from './box-log.ts';

const day = 24 * 60 * 60 * 1000;
const deletedAt = 1000 * day;

const uuid = (at: number): string => `00000000-0000-4000-8000-${String(at).padStart(12, '0')}`;

// The history of an agent as Claude keeps it, in a made-up home: one file, and a folder beside it.
const putHistory = async (home: string, id: string, project = 'a'): Promise<void> => {
  const folder = join(home, '.claude', 'projects', project);
  await mkdir(join(folder, id, 'subagents'), { recursive: true });
  await writeFile(join(folder, id, 'subagents', 'one.jsonl'), '{}\n');
  await writeFile(join(folder, `${id}.jsonl`), '{}\n');
};

// One that did some work and whose context was cleared once, so that it has two histories.
const entries = (session: string, second: string): Draft[] => [
  {
    kind: 'session.created',
    session,
    body: { agent: 'claude', title: 'A title', message: { text: 'secret' } },
  },
  { kind: 'session.state', session, term: 1, body: { run: 'finished', doing: 'none' } },
  { kind: 'note', session, term: 1, body: { text: 'It was cleared.', history: second } },
];

const mark = (session: string, deleted: boolean): Draft => ({
  kind: 'session.deleted',
  session,
  body: { deleted },
});

export const deletedSession = {
  deletedAt,
  // When it is to be erased.
  due: deletedAt + 8 * day,
  uuid,
  of: (at: number): string => `${BOX}-${uuid(at)}`,
  putHistory,
  entries,
  mark,
};
