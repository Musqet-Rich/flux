import { expect, test } from 'vitest';

import { say } from '../../test/running-agent.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { runningBox } from '../../test/running-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const agent = scriptedAgent((messages) => messages.map(({ text }) => say(`re: ${text}`)));
const without = (options: object = {}): Promise<RunningBox> =>
  runningBox(agent, { agents: new Map([['claude', undefined]]), ...options });

test('with nothing to run it a message waits, and its session says why, once', async () => {
  const box = await without();
  const { session, id } = box.open('one');
  expect(box.result(id)).toMatchObject({ state: 'done' });
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'no_agent' });
  box.send(session, 'two');
  box.sessions.look();
  const said = box.bodies('session.state', session).filter(({ why }) => why === 'no_agent');
  expect(said).toHaveLength(1);
  expect(box.store.queue(session).map(({ body }) => body.status)).toEqual(['waiting', 'waiting']);
  expect(box.bodies('turn.ended')).toEqual([]);
  expect(box.troubles).toEqual([]);
});

test('what waited runs exactly once when fluxd next starts with an agent', async () => {
  const before = await without();
  const { session } = before.open('one');
  before.send(session, 'two');
  await before.sessions.close();
  // Once more without one changes nothing.
  const between = await without({ in: before.folder });
  await between.sessions.close();

  const { watched, starts } = watchedAgent(agent);
  const box = await runningBox(watched, { in: before.folder });
  await box.turns(session, 2);
  const answers = (): string[] => box.bodies('msg.agent', session).map(({ text }) => text);
  expect(answers()).toEqual(['re: one', 're: two']);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
  expect(box.store.queue(session)).toEqual([]);
  expect(starts).toHaveLength(1);
  await box.sessions.close();

  const later = await runningBox(watched, { in: before.folder });
  later.sessions.look();
  later.send(session, 'three');
  await later.turns(session, 3);
  expect(answers()).toEqual(['re: one', 're: two', 're: three']);
});

test('a session that is deleted, or has nothing waiting, is left as it is', async () => {
  const box = await without();
  const { session } = box.open('one');
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  const count = box.written(session).length;
  await box.sessions.close();
  const again = await without({ in: box.folder });
  again.sessions.look();
  expect(again.written(session)).toHaveLength(count);
});

test('an agent that Flux does not know is refused as before', async () => {
  const box = await without();
  const { id } = box.open('one', { agent: 'other' });
  expect(box.result(id)).toEqual({ id, state: 'refused', code: 'unsupported' });
  expect(box.store.values('session.created')).toEqual([]);
});
