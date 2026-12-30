// @full-writes
import { expect, test } from 'vitest';

import { killedSession } from '../../test/killed-session.ts';
import { runningBox } from '../../test/running-box.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { awakeClock } from '../away/awake-clock.ts';
import { lastAwake } from '../away/last-awake.ts';

const start = 1_800_000_000_000;
const now = (): number => start + 48 * 60 * 60_000;

test('killed in its work and started again with an old note, it asks, and only once', async () => {
  const folder = await tempFolder();
  // After the first words of its agent.
  await killedSession.killed(folder, 3, 'after');
  lastAwake(folder).write(start);
  const read: string[] = [];
  const agent = scriptedAgent((messages) => {
    read.push(...messages.map(({ text }) => text));
    return [];
  });
  const box = await runningBox(agent, { in: folder, now, awake: awakeClock(folder, now) });
  const session = String(box.store.values('session.state')[0]?.session);
  await box.turns(session, 1);
  const asks = { run: 'needs_you', why: 'away', awaySince: start };
  expect(box.state(session)).toMatchObject(asks);
  await box.sessions.close();
  // Killed once more, with a note that is as old.
  const next = await runningBox(agent, { in: folder, now, awake: awakeClock(folder, now) });
  next.sessions.look();
  expect(next.bodies('turn.ended', session)).toHaveLength(1);
  expect(next.state(session)).toMatchObject(asks);
  expect(read).toEqual([]);
});
