// @full-writes
import { expect, test } from 'vitest';

import { aFile, pathOf, putFile } from '../../test/a-file.ts';
import { byText } from '../../test/by-text.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { type HandAgent, handAgent } from '../../test/hand-agent.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { AgentSession } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

type Answer = ReturnType<AgentSession['send']>;

const begun = async (
  box: RunningBox,
  text = 'hello',
): Promise<{ session: string; id: string; turn: string }> => {
  const { session, id } = box.open(text);
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  return { session, id, turn: await box.running(session) };
};
// An agent by hand, in the turn of its first message, that gives these answers to what it is sent.
const byHand = async (
  ...answers: (Answer | Error)[]
): Promise<{
  box: RunningBox;
  hand: HandAgent;
  session: string;
  id: string;
  send: (text: string) => string;
}> => {
  const hand = handAgent({
    send: () => {
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return answer ?? 'given';
    },
  });
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' });
  return { box, hand, session, id, send: (text) => box.send(session, text, 'steer') };
};
const reads = (box: RunningBox, session: string): string[][] =>
  box.bodies('turn.ended', session).map(({ read }) => read);
const waits = (box: RunningBox, session: string): unknown[] =>
  box.queue(session).map(({ id, status }) => [id, status]);

test('after a Stop, steers that were not read are held in front, and are read once', async () => {
  const script = byText({ hello: [say('I begin.'), { do: 'wait', until: never }] });
  const box = await runningBox(scriptedAgent(script));
  const { session, id, turn } = await begun(box);
  const queued = box.send(session, 'queued');
  const one = box.send(session, 'one', 'steer');
  const two = box.send(session, 'two', 'steer');
  box.command('session.stop', { turn }, { to: session });
  await box.turns(session, 1);
  expect(waits(box, session)).toEqual([one, two, queued].map((held) => [held, 'held']));
  const more = box.send(session, 'more', 'steer');
  await box.turns(session, 3);
  // The process that dropped them takes them no more, so all four wait for a new one.
  expect(reads(box, session)).toEqual([[id], [one, two, more], [queued]]);
});

test('no steer gets before one that the running agent dropped and takes no more', async () => {
  const { send, box, session, id, hand } = await byHand('given', 'given', 'resume-first');
  const one = send('one');
  // By itself, without a Stop.
  hand.tell({ kind: 'message', id: one, state: 'dropped' });
  expect(waits(box, session)).toEqual([[one, 'held']]);
  const two = send('two');
  expect(waits(box, session)).toEqual([one, two].map((waiting) => [waiting, 'waiting']));
  hand.tell({ kind: 'turn-ended', how: 'finished', answered: [id], usage: [] });
  await hand.gave(5);
  // Another process takes it.
  expect(hand.given.map((given) => given.id)).toEqual([id, one, one, one, two]);
});

test('if the agent dies, a steer it had not read goes on after the "carry on", and is read once', async () => {
  const go = Promise.withResolvers<void>();
  const steps = byText({
    hello: [say('I begin.'), { do: 'wait', until: go.promise }, { do: 'crash' }],
  });
  const box = await runningBox(scriptedAgent(steps));
  const { session, id } = await begun(box);
  const steer = box.send(session, 'steer', 'steer');
  go.resolve();
  await box.turns(session, 2);
  const carryOn = box.bodies('msg.user', session).find(({ from }) => from === 'flux')?.id;
  expect(reads(box, session)).toEqual([[id], [carryOn, steer]]);
});

test('if fluxd is ended, its history says which steers the agent had read', async () => {
  const tool = Promise.withResolvers<void>();
  const steps = byText({
    hello: [say('I begin.'), { do: 'tool', tool: 'Bash', output: '', until: tool.promise }],
    early: [say('I read it.'), { do: 'wait', until: never }],
  });
  const agent = scriptedAgent(steps);
  const box = await runningBox(agent);
  const { session, id } = await begun(box);
  const early = box.send(session, 'early', 'steer');
  tool.resolve();
  await box.until(() => box.bodies('msg.agent', session).length > 1);
  const late = box.send(session, 'late', 'steer');
  expect(box.queue(session)).toEqual([]);
  await box.sessions.close();
  const again = await runningBox(agent, { in: box.folder });
  await again.turns(session, 2);
  const [cut, next] = again.bodies('turn.ended', session);
  expect(cut).toMatchObject({ how: 'cut', read: [id, early], unsure: [] });
  expect(next?.read).toContain(late);
  expect(reads(again, session).flat()).toHaveLength(4);
});

test('a steer that cannot be written is not given, and is tried again', async () => {
  const disk = fullDisk((kinds) => kinds.includes('msg.user'));
  disk.full = false;
  const steps = byText({ hello: [say('I begin.'), { do: 'wait', until: never }] });
  const box = await runningBox(scriptedAgent(steps), { around: disk.around });
  const { session } = await begun(box);
  disk.full = true;
  const one = box.send(session, 'one', 'steer');
  const two = box.send(session, 'two', 'steer');
  expect(waits(box, session)).toEqual([one, two].map((waiting) => [waiting, 'waiting']));
  expect(box.troubles).not.toEqual([]);
  disk.full = false;
  box.sessions.look();
  expect(waits(box, session)).toEqual([]);
  const texts = box.bodies('msg.user', session).map(({ text }) => text);
  expect(texts).toEqual(['hello', 'one', 'two']);
});

test.each<[string, Answer | Error]>([
  ['does not take it', 'repeat'],
  ['cannot be reached', new Error('made up')],
])('if the agent %s, the turn is closed and the steer is not lost', async (_, answer) => {
  const { box, session, send, hand } = await byHand('given', answer);
  const steer = send('steer');
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'failed' }]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'failed' });
  expect(box.queue(session)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: steer, status: 'held' })]),
  );
  expect(hand.given).toHaveLength(2);
});

test('a steer with a file that a Stop took back goes again with its file', async () => {
  const read: string[] = [];
  const steps = byText({ hello: [say('I begin.'), { do: 'wait', until: never }] });
  const agent = scriptedAgent((messages) => {
    read.push(...messages.map(({ text }) => text));
    return steps(messages);
  });
  const box = await runningBox(agent);
  const { session, turn } = await begun(box);
  const file = aFile('abc');
  putFile(box.attachments, file);
  const args = { message: { text: 'two', attachments: [file.named] }, mode: 'steer' as const };
  const message = box.command('session.send', args, { to: session });
  box.command('session.stop', { turn }, { to: session });
  await box.turns(session, 1);
  expect(box.queue(session)).toMatchObject([
    { id: message, status: 'held', message: args.message },
  ]);
  box.command('queue.now', { message }, { to: session });
  await box.turns(session, 2);
  expect(read).toEqual(['hello', expect.stringContaining(pathOf(box.attachments, file))]);
});
