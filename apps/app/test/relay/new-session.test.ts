import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { tempFolder } from '../../../fluxd/test/temp-folder.ts';
import type { Connection } from '../../src/connection/connection.ts';
import type { NewSession } from '../../src/new/new-session.ts';
import { whyWaits } from '../../src/chat/why-waits.ts';
import { reached } from '../reached.ts';
import type { Value } from '../../src/connection/value-list.ts';
import { answersIn } from './in-session.ts';
import { letIn } from './let-in.ts';

// What the screen for a new session does, at a real fluxd behind the real relay.

const patience = 30_000;

const begin = (connection: Connection, fresh: NewSession, folder = ''): void => {
  fresh.draft.set('Hello there');
  fresh.folder.set(folder);
  for (const { box } of connection.boxes.now().boxes) fresh.start(box);
};
const rowsWait = (row: SessionRow | undefined, values: readonly Value[]): string | undefined =>
  row && whyWaits(row, values, 0)?.text;
const listed = async (connection: Connection): Promise<readonly SessionRow[]> => {
  await reached(connection.sessions, ({ sessions }) => sessions.length > 0);
  return connection.sessions.now().sessions;
};

test(
  'in a folder that is there it begins, once, and is answered',
  async () => {
    const { connection, fresh, opened } = await letIn();
    begin(connection, fresh, await tempFolder());
    fresh.start('nobody');
    await reached(fresh.starting, ({ is }) => is === 'nothing');
    const [row, ...others] = await listed(connection);
    expect(others).toEqual([]);
    expect(row?.title).toBe('Hello there');
    expect(opened.mock.calls).toEqual([[row?.session]]);
    expect(fresh.draft.now()).toBe('');
    const feed = connection.follow(String(row?.session));
    await reached(feed, (view) => answersIn(view).includes('re: Hello there'));
  },
  patience,
);

test(
  'in a folder that is not there it does not, and what was written stays',
  async () => {
    const { connection, fresh, opened } = await letIn();
    begin(connection, fresh, '/not/there');
    await reached(fresh.starting, ({ is }) => is !== 'sent');
    expect(fresh.starting.now()).toMatchObject({
      is: 'refused',
      code: 'not_possible',
      where: '/not/there',
      isRepo: false,
    });
    expect([fresh.draft.now(), fresh.folder.now()]).toEqual(['Hello there', '/not/there']);
    expect(connection.sessions.now().sessions).toEqual([]);
    expect(opened).not.toHaveBeenCalled();
  },
  patience,
);

test(
  'without a Claude Code the session is there and says so, and goes on once there is one',
  async () => {
    const { stop, start, connection, fresh } = await letIn();
    await stop();
    await reached(connection, ({ state }) => state !== 'ready');
    const without = await start('none');
    connection.tryNow();
    await reached(connection, ({ state }) => state === 'ready');
    begin(connection, fresh);
    await reached(connection.sessions, ({ sessions }) => sessions[0]?.state?.why === 'no_agent');
    const [row] = await listed(connection);
    const { values } = connection.values.now();
    expect(rowsWait(row, values)).toContain('Install it there, then start fluxd again.');

    await without.close();
    await reached(connection, ({ state }) => state !== 'ready');
    await start();
    connection.tryNow();
    const feed = connection.follow(String(row?.session));
    await reached(feed, (view) => answersIn(view).includes('re: Hello there'));
  },
  patience,
);
