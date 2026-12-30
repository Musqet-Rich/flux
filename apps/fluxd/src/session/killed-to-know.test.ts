// @full-writes
import { expect, test } from 'vitest';

import { killedSession } from '../../test/killed-session.ts';
import { tempFolder } from '../../test/temp-folder.ts';

const { killed, again, atRest } = killedSession;

// From its command, over what the first turn writes, to the end of the turn that it was given in. Killed
// before a write it is as after the one before it.
test.each([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])(
  'with one that is only to be known, killed after write %i: it is read once, and lost never',
  async (write) => {
    const folder = await tempFolder();
    await killed(folder, write, 'after', ['to-know']);
    const { box, agent, session } = await again(folder);
    const [note, ...others] = box
      .bodies('command')
      .filter(({ name }) => name === 'session.send')
      .map(({ id }) => id);
    expect(note).toBeDefined();
    // If the message did not come any more, it waits for this one.
    box.send(session, 'three');
    await atRest(box, session);
    const times = (word: string): number =>
      agent.read().filter((text) => text.includes(word)).length;
    expect([times('note'), times('two')]).toEqual([1, others.length]);
    const read = box.bodies('turn.ended', session).flatMap((turn) => turn.read);
    expect(read.filter((id) => id === note)).toHaveLength(1);
    expect(new Set(read).size).toBe(read.length);
    expect(box.store.toKnow(session)).toEqual([]);
  },
  20_000,
);
