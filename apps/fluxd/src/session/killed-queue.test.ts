// @full-writes
import { expect, test } from 'vitest';

import { killedSession, type When } from '../../test/killed-session.ts';
import { tempFolder } from '../../test/temp-folder.ts';

const { killed, again } = killedSession;

// What each message in the queue comes to, by the commands that got as far as the log.
test.each<[number, When]>([
  // A command without a result. Before a later write it is as after the one before it.
  ...[2, 3, 4, 5, 6, 7].map((write): [number, When] => [write, 'before']),
  // The last result, the first message given, read, and the ends and starts of the turns behind it.
  ...[7, 8, 9, 11, 12, 14, 15].map((write): [number, When] => [write, 'after']),
])(
  'with messages in the queue, killed at write %i, %s it: none is lost or doubled',
  async (write, when) => {
    const folder = await tempFolder();
    await killed(folder, write, when, ['queue']);
    const { box, agent, session } = await again(folder);
    const asked = (name: string): string[] =>
      box
        .bodies('command')
        .filter((one) => one.name === name)
        .map(({ id }) => id);
    const results = box.bodies('command.result');
    expect(results.map(({ id, state }) => [id, state])).toEqual(
      box.bodies('command').map(({ id }) => [id, 'done']),
    );
    // The queue is sent in this order, then one is edited, one is removed, and one is sent now.
    const queued = ['one', 'two', 'three'].slice(0, asked('session.send').length);
    const wanted = new Set(['hello', ...queued]);
    const edits = new Map(asked('queue.edit').map(() => ['one', 'better']));
    for (const text of asked('queue.remove').map(() => 'two')) wanted.delete(text);
    const texts = agent.read().filter((text) => !text.startsWith('This is from Flux.'));
    expect(texts).toHaveLength(wanted.size);
    expect(new Set(texts)).toEqual(
      new Set([...wanted].map((text) => new Map([[text, text], ...edits]).get(text))),
    );
    const read = box.bodies('turn.ended', session).flatMap((turn) => turn.read);
    expect(new Set(read).size).toBe(read.length);
  },
  20_000,
);
