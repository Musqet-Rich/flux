// @full-writes
import { expect, test } from 'vitest';

import { ended, handAgent } from '../../test/hand-agent.ts';
import { killedSession, type When } from '../../test/killed-session.ts';
import { runningBox } from '../../test/running-box.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { AgentHistory } from '../agent/agent.ts';

const { killed, again } = killedSession;

test.each<[number, When, string]>([
  [2, 'before', 'the message is given'],
  [2, 'after', 'the message is given'],
  [3, 'before', 'it is noted that they go with it'],
  [3, 'after', 'it is noted that they go with it'],
  [6, 'after', 'the end of the turn'],
])('killed at write %i, %s %s: the agent reads the instructions once', async (write, when) => {
  const folder = await tempFolder();
  await killed(folder, write, when, ['instructions']);
  const { agent, box, session } = await again(folder);
  // By the line, as the agent keeps it.
  const lines = agent.read();
  expect(lines.filter((line) => /^(?:Be brief\.|hello)$/u.test(line))).toEqual([
    'Be brief.',
    'hello',
  ]);
  // The person's own words are as they were.
  expect(box.bodies('msg.user', session)[0]?.text).toBe('hello');
  const notes = box.bodies('note', session).filter(({ text }) => text.includes('instructions'));
  expect(notes).toHaveLength(1);
});

const history = (): Promise<AgentHistory> => Promise.resolve({ read: new Set(), doubtful: true });

test.each<When>(['before', 'after'])(
  'killed %s the first words: they go again with "carry on", as the agent may have compacted since',
  async (when) => {
    const folder = await tempFolder();
    await killed(folder, 4, when, ['instructions']);
    const { agent, box, session } = await again(folder);
    const lines = agent.read();
    expect(lines.filter((line) => /^(?:Be brief\.|hello)$/u.test(line))).toEqual([
      'Be brief.',
      'hello',
      'Be brief.',
    ]);
    const notes = box.bodies('note', session).filter(({ text }) => text.includes('instructions'));
    expect(notes).toHaveLength(1);
  },
);

test('killed, and nobody can tell if the message was read: they go with the next one', async () => {
  const folder = await tempFolder();
  await killed(folder, 4, 'after', ['instructions']);
  const hand = handAgent();
  const box = await runningBox({ ...hand.agent, history }, { in: folder });
  const session = String(box.store.values('session.state')[0]?.session);
  box.sessions.look();
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)[0]?.unsure).toHaveLength(1);
  const next = box.send(session, 'go on');
  box.command('session.continue', {}, { to: session });
  await hand.gave(1);
  expect(hand.given[0]?.text).toMatch(/\nBe brief\.\n[^]*\n\ngo on$/u);
  hand.tell({ kind: 'turn-opened', by: 'message' }, { kind: 'message', id: next, state: 'read' });
  hand.tell(ended([next]));
  box.send(session, 'and then');
  await hand.gave(2);
  expect(hand.given[1]?.text).toBe('and then');
  const notes = box.bodies('note', session).filter(({ text }) => text.includes('instructions'));
  expect(notes).toHaveLength(1);
});
