import type { Message } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type AFile, aFile, putFile } from '../../test/a-file.ts';
import { readIn } from '../../test/read-in.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { WorktreeWorld } from '../../test/worktree-world.ts';
import { ask, worktreeWorld } from '../../test/worktree-world.ts';
import type { Step } from '../agent/script.ts';

// A message whose files are not here yet, to a session whose agent asked for a worktree that could not
// be made (4-session-life, 3.2 and 3.5).

const notMade =
  'This is from Flux. The worktree that you asked for could not be made, so you are still in the folder where you were. You may ask for one again.';
const byThePerson =
  'Do not go on with your last work by yourself: go by what the operator says next.';

interface World extends WorktreeWorld {
  readonly session: string;
  readonly file: AFile;
  readonly send: () => void;
}

// `ended`: resolves once the turn in which the agent asked is over, if a while has to pass after it.
const world = async (
  steps: readonly Step[],
  ended: (box: RunningBox, session: string) => Promise<void> = () => Promise.resolve(),
): Promise<World> => {
  let time = 1000;
  const its = await worktreeWorld(steps, { now: () => time });
  const { box, asked, failed } = its;
  const { session } = box.open('go');
  await ended(box, session);
  time += 5 * 60_000;
  box.sessions.look();
  await box.until(() => asked.length === 1);
  failed();
  await box.until(() => box.state(session)?.why === 'worktree_failed');
  const file = aFile('abc');
  const message: Message = { text: 'late', attachments: [file.named] };
  return {
    ...its,
    session,
    file,
    send: () => {
      box.command('session.send', { message, mode: 'queue' }, { to: session });
    },
  };
};

test('the agent hears at once that there is no worktree, and waits for the message', async () => {
  const { box, session, asked, file, send } = await world([ask]);
  send();
  await box.turns(session, 2);
  expect(readIn(box, session)).toEqual([['go'], [`${notMade} ${byThePerson}`]]);
  putFile(box.attachments, file);
  box.sessions.look();
  await box.turns(session, 3);
  expect(readIn(box, session).at(-1)).toEqual(['late']);
  expect(asked).toHaveLength(1);
  expect(box.state(session)).toMatchObject({ folder: box.folder, afterTurn: null });
});

test('until it can go, the agent still carries on with work that the service cut', async () => {
  const out = { how: 'out', why: 'service', reason: 'no answer' } as const;
  const { box, session, send } = await world([ask, { do: 'end-turn', as: out }], (its, id) =>
    its.turns(id, 1),
  );
  send();
  await box.turns(session, 2);
  const [, [text = ''] = []] = readIn(box, session);
  expect(text).toContain(notMade);
  expect(text).toContain('carry on');
  expect(text).not.toContain(byThePerson);
  expect(box.queue(session)).toMatchObject([{ from: 'operator', status: 'waiting' }]);
});
