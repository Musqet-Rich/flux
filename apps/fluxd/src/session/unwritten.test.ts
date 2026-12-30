// @full-writes
import { stat } from 'node:fs/promises';
import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import type { AgentEvent, TurnEnded } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };

test('an agent whose answer cannot be written is ended, and the session goes on once it can', async () => {
  const agent = watchedAgent(scriptedAgent(byText({ hello: [say('An answer.'), say('More.')] })));
  const disk = fullDisk((kinds) => kinds.some((kind) => ['msg.agent', 'note'].includes(kind)));
  const box = await runningBox(agent.watched, { around: disk.around });
  const { session, id } = box.open('hello');
  await box.until(() => box.troubles.length > 0);
  // It is asked first what the turn used.
  await box.until(() => agent.running() === 0);
  expect(box.state(session)?.doing).toBe('turn');
  // Still full: it is tried again, and nothing else is given.
  box.sessions.look();
  await box.until(() => box.troubles.length > 1);
  const more = box.send(session, 'more');
  await box.until(() => box.troubles.length > 2);
  expect(box.bodies('msg.user', session)).toHaveLength(1);
  disk.full = false;
  box.sessions.look();
  await box.turns(session, 3);
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'cut', read: [id] },
    { how: 'finished' },
    { how: 'finished', read: [more] },
  ]);
  expect(agent.starts).toHaveLength(2);
  expect(box.bodies('msg.agent', session)).toEqual([]);
});

test('what the log refuses closes the turn, as no later try can mend it', async () => {
  const { agent, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  const second = box.send(session, 'second');
  await gave(1);
  tell(opened, { ...(ended([id]) as TurnEnded), files: 0.5 });
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'failed' }]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'failed' });
  expect(box.queue(session)).toMatchObject([{ id }, { id: second, status: 'held' }]);
  expect(box.troubles).toHaveLength(1);
});

test('odd words and numbers of the agent do not end it', async () => {
  const work = { id: '00000000-0000-4000-8000-000000000001', description: 'x'.repeat(100_000) };
  const { agent, gave, tell } = handAgent({
    contextSize: () => Promise.resolve({ size: 0.5, window: 1 }),
  });
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await gave(1);
  const nameless = { id: '00000000-0000-4000-8000-000000000002', description: '' };
  tell(opened, { kind: 'background', work: [work, nameless] }, ended([id]));
  // Until the size was given, and looked at.
  await stat(box.folder);
  box.send(session, 'more');
  await gave(2);
  expect(box.state(session)).toMatchObject({
    background: [{ title: 'x'.repeat(200) }, { title: nameless.id }],
    context: null,
  });
  expect(box.troubles).toEqual([]);
});

test('closing waits for an agent that was ended because of a failed write', async () => {
  const steps: string[] = [];
  const end = async (): Promise<void> => {
    // As long as a process may take.
    await stat('.');
    steps.push('gone');
  };
  const { agent, gave, tell } = handAgent({ end });
  const disk = fullDisk((kinds) => kinds.includes('msg.agent'));
  const box = await runningBox(agent, { around: disk.around });
  box.open('hello');
  await gave(1);
  tell(opened, { kind: 'text', text: 'An answer.' });
  await box.sessions.close();
  expect(steps).toEqual(['gone']);
});
