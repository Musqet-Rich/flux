// @full-writes
import { expect, test } from 'vitest';

import { killedSession, type When } from '../../test/killed-session.ts';
import { tempFolder } from '../../test/temp-folder.ts';

const { killed, again } = killedSession;

test.each<[number, When, string]>([
  [2, 'before', 'the message is given'],
  [2, 'after', 'the message is given'],
  [3, 'before', 'it is noted that they go with it'],
  [3, 'after', 'it is noted that they go with it'],
  [4, 'before', 'the first words'],
  [4, 'after', 'the first words'],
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
