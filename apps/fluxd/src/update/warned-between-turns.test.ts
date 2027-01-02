// @full-writes
import { expect, test } from 'vitest';

import { handAgent } from '../../test/hand-agent.ts';
import { handUpdate, nextVersion as next } from '../../test/hand-update.ts';
import { rounds } from '../../test/rounds.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { updatingBox } from '../../test/updating-box.ts';
import { begins, ends, opened, out, read, say } from '../../test/warned-world.ts';

// An update that comes between two turns of an agent that holds the warning of it unread.

const old = '3.0.0-rc.1';
const warning = expect.stringContaining('Flux on this computer is about to be updated.') as string;
const carryOn = expect.stringContaining('Now carry on where you stopped.') as string;

test('if its turn was lost to the service with that unread, the update goes ahead, and the agent carries on', async () => {
  const agent = handAgent();
  const box = await updatingBox(await tempFolder(), agent.agent);
  const hand = handUpdate();
  const end = await box.start(old, hand.here);
  box.open('hello');
  await agent.gave(1);
  const ids = agent.given.map(({ id }) => id);
  agent.tell(opened, ...ids.map((id) => read(id)), say('I begin.'), begins('one'));
  box.update();
  await agent.gave(2);
  agent.tell(ends('one'), out(ids));
  await hand.until('restart');
  await end();
  // Longer than a session waits before it tries the service again.
  box.later(10 * 60_000);
  await box.start(next, handUpdate().here);
  await agent.gave(3);
  await rounds();
  expect(agent.given.map(({ text }) => text)).toEqual(['hello', warning, carryOn]);
});
