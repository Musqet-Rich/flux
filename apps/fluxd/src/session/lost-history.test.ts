// @full-writes
import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { forgetfulAgent, withHistory } from '../../test/watched-agent.ts';
import type { AgentEvent, AgentHistory } from '../agent/agent.ts';

const none = async (): Promise<undefined> => {};
const died: AgentEvent = { kind: 'exited', how: 'died', reason: 'made up' };

test('without its history a message is not taken for unread, and is given once', async () => {
  const given: string[] = [];
  const go = Promise.withResolvers<void>();
  const steps = byText({ deploy: [{ do: 'wait', until: go.promise }, { do: 'crash' }] });
  const { agent, forget } = forgetfulAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return steps(messages);
  });
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  const deploy = box.send(session, 'deploy');
  await box.until(() => given.length === 2);
  forget();
  go.resolve();
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ read: [], unsure: [deploy] });
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  box.send(session, 'thanks');
  await box.turns(session, 3);
  expect(given.slice(0, 2)).toEqual(['hello', 'deploy']);
  expect(given).toHaveLength(3);
  // It learns of the one that may not have been read, and does not get it as a message.
  expect(given[2]).toMatch(
    /operator \(it may not have been acted on\):\n> deploy[^]*:\n\nthanks$/u,
  );
  // The new one is told apart, though the turn before it was cut.
  expect(box.bodies('note', session)).toHaveLength(2);
});

test.each([
  ['said that it read it', [{ kind: 'message', state: 'read' }]],
  ['answered', [{ kind: 'text', text: 'Deployed.' }]],
  ['used a tool', [{ kind: 'tool-started', tool: 'Bash', input: {} }]],
])('nor in a first turn, if the agent %s', async (_, events) => {
  const hand = handAgent();
  const box = await runningBox(withHistory(hand.agent, none));
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell(
    { kind: 'turn-opened', by: 'message' },
    ...events.map((event) => ({ ...event, id }) as AgentEvent),
    died,
  );
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'cut', unsure: [id] }]);
  expect(box.queue(session)).toEqual([]);
});

test('with no history yet, and no word from the agent, the message was not read', async () => {
  const hand = handAgent();
  const box = await runningBox(withHistory(hand.agent, none));
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell(died);
  await hand.gave(2);
  expect(hand.given.map((one) => one.id)).toEqual([id, id]);
  hand.tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  expect(box.bodies('note', session)).toEqual([{ text: 'made up' }]);
});

test('once a turn has ended in it, an agent without its history says nothing of a message', async () => {
  const hand = handAgent();
  const box = await runningBox(withHistory(hand.agent, none));
  const { session } = box.open('hello');
  await hand.gave(1);
  // It did not go well, but it did end.
  const failed = { ...ended([]), how: 'failed', why: 'other', reason: 'made up' } as AgentEvent;
  hand.tell({ kind: 'turn-opened', by: 'message' }, {
    ...failed,
    answered: [hand.given[0]?.id],
  } as AgentEvent);
  const second = box.send(session, 'second');
  await hand.gave(2);
  hand.tell(died);
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ how: 'cut', unsure: [second] });
  // The next one begins anew, so with it a message that nobody speaks of was not read.
  const third = box.send(session, 'third');
  await hand.gave(3);
  hand.tell(died);
  await hand.gave(4);
  expect(hand.given.map(({ id }) => id).slice(2)).toEqual([third, third]);
});

test('an agent that lost its history says so, also if no turn has ended in it', async () => {
  const { agent, forget } = forgetfulAgent(() => [say('Hi.'), { do: 'crash' }]);
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await box.turns(session, 2);
  forget();
  box.send(session, 'more');
  await box.turns(session, 3);
  expect(box.bodies('note', session)[2]?.text).toContain('no longer has its history');
});

test('also when another fluxd runs it by then', async () => {
  const script = byText({ more: [{ do: 'crash' }] });
  const box = await runningBox(forgetfulAgent(script).agent);
  const { session } = box.open('hello');
  await box.until(() => typeof box.state(session)?.context === 'number');
  box.send(session, 'more');
  await box.turns(session, 3);
  await box.sessions.close();
  const again = await runningBox(forgetfulAgent(script).agent, { in: box.folder });
  again.send(session, 'hello');
  await again.until(() => again.bodies('note', session).length === 2);
  const sizes = again.bodies('session.state', session).map(({ context }) => context);
  expect(sizes.slice(sizes.indexOf(0))).toContain(null);
});

test('another fluxd knows of a turn that ended, though the agent never told its size', async () => {
  const [hand, other] = [handAgent(), handAgent()];
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  await box.sessions.close();
  const again = await runningBox(other.agent, { in: box.folder });
  again.send(session, 'more');
  await other.gave(1);
  expect(again.bodies('note', session)).toHaveLength(1);
});

test.each([
  ['has nothing in it, it gets the chat', false, /<chat>[^]*hello[^]*\n\nmore$/u],
  ['cannot be understood, it may know the chat', true, /^more$/u],
])('if the history that an agent goes on with %s', async (_, doubtful, text) => {
  const [hand, other] = [handAgent(), handAgent()];
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  await box.sessions.close();
  const history = (): Promise<AgentHistory> => Promise.resolve({ read: new Set(), doubtful });
  const again = await runningBox({ ...other.agent, history }, { in: box.folder });
  again.send(session, 'more');
  await other.gave(1);
  expect(other.given[0]?.text).toMatch(text);
  // The log has what the person wrote.
  expect(again.bodies('msg.user', session)[1]?.text).toBe('more');
});
