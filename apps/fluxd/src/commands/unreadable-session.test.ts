// @full-writes
import { expect, test } from 'vitest';

import { payingBox } from '../../test/paying-box.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import type { LogStore } from '../log/log-store.ts';

const { key, and, answer } = signIns;
// Stands for a read of all sessions at once.
const all = 'all';

// A log in which one session cannot be read, once there is a name of one in here.
const spoiling = (): { around: (store: LogStore) => LogStore; bad: Set<string> } => {
  const bad = new Set<string>();
  const values: (store: LogStore) => LogStore['values'] = (store) => (kind, session) => {
    for (const one of bad) if (one === (session ?? all)) throw new TypeError('made up');
    return store.values(kind, session);
  };
  return { bad, around: (store) => ({ ...store, values: values(store) }) };
};

test.each([
  ['first', (first: string): string => first],
  ['last', (_: string, last: string): string => last],
])('a yes taken back ends every agent it can, also if the %s session fails', async (_, pick) => {
  const { watched, running } = await payingBox(and(key));
  const { around, bad } = spoiling();
  const box = await runningBox(watched, { around });
  const sessions = [box.open('one').session, box.open('two').session] as const;
  const asks = (): boolean => sessions.every((one) => box.state(one)?.why === 'sign_in');
  await box.until(asks);
  const asked = answer(box, sessions[0], 'use');
  box.sessions.look();
  await Promise.all(sessions.map((one) => box.turns(one, 1)));
  expect(running()).toBe(2);
  bad.add(pick(...sessions));
  answer(box, sessions[0], null, asked);
  box.sessions.look();
  expect(running()).toBe(1);
  expect(box.troubles).toHaveLength(1);
  bad.clear();
  box.sessions.look();
  expect(running()).toBe(0);
});

// Two sessions with a message that waits, in a box that starts anew.
const again = async (): Promise<{ folder: string; sessions: [string, string] }> => {
  const box: RunningBox = await runningBox(
    scriptedAgent(() => []),
    { agents: new Map([['claude', undefined]]) },
  );
  const sessions: [string, string] = [box.open('one').session, box.open('two').session];
  await box.sessions.close();
  return { folder: box.folder, sessions };
};

test('one that cannot be read at the start keeps no other waiting, and is tried again', async () => {
  const { folder, sessions } = await again();
  const [first, second] = sessions;
  const { around, bad } = spoiling();
  bad.add(first);
  const { watched, starts } = watchedAgent(scriptedAgent(() => []));
  const box = await runningBox(watched, { in: folder, around });
  await box.turns(second, 1);
  expect(starts).toHaveLength(1);
  expect(box.troubles).toHaveLength(1);
  bad.clear();
  box.sessions.look();
  await box.turns(first, 1);
  expect(starts).toHaveLength(2);
});

test('nor does it keep the histories of the others from being renewed', async () => {
  const { folder, sessions } = await again();
  const { around, bad } = spoiling();
  const renewed: string[] = [];
  const box = await runningBox(
    {
      ...scriptedAgent(() => []),
      renewHistory: ({ session }) => {
        renewed.push(session);
        return Promise.resolve();
      },
    },
    { in: folder, around },
  );
  await Promise.all(sessions.map((one) => box.turns(one, 1)));
  bad.add(sessions[0]);
  await box.sessions.renewHistories();
  expect(renewed).toHaveLength(1);
});

test('if the list of sessions cannot be read, no history is renewed, and that is said', async () => {
  const { around, bad } = spoiling();
  const box = await runningBox(
    scriptedAgent(() => []),
    { around },
  );
  bad.add(all);
  await box.sessions.renewHistories();
  expect(box.troubles).toHaveLength(1);
});
