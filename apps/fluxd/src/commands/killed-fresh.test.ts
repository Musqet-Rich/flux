// @full-writes
import { expect, test } from 'vitest';

import { killedSession } from '../../test/killed-session.ts';
import { tempFolder } from '../../test/temp-folder.ts';

const { killed, again } = killedSession;

// From the end of the first turn on. Killed before a write it is as after the one before it.
test.each([5, 6, 7, 8, 9, 10, 11, 12])(
  'killed after write %i: the context is never cleared without its message, nor the other way round',
  async (write) => {
    const folder = await tempFolder();
    await killed(folder, write, 'after', ['fresh']);
    const { box, agent, session } = await again(folder);
    const wanted = box.bodies('command').filter(({ name }) => name === 'session.send').length;
    const lines = box.bodies('note', session).filter(({ history }) => typeof history === 'string');
    expect(agent.read().filter((text) => text.includes('two'))).toHaveLength(wanted);
    expect(lines).toHaveLength(wanted);
    expect(box.queue(session)).toEqual([]);
  },
  20_000,
);
