import type { QueueItem } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { RunningBox } from '../../test/start-box.ts';
import { ask, worktreeWorld } from '../../test/worktree-world.ts';
import { folderMessage } from './folder-message.ts';
import type { SessionLog } from './session-log.ts';
import { turnEntries } from './turn-entries.ts';

const PLACE = '/a/worktree';
const BRANCH = 'flux-1';
const { goOn, goByThePerson, keep, placeOf } = folderMessage;
const place = placeOf(PLACE, BRANCH);

const item = (more: Partial<QueueItem> = {}): QueueItem => ({
  id: '00000000-0000-4000-8000-00000000000a',
  from: 'flux',
  mode: 'steer',
  status: 'waiting',
  message: { text: `${place} It is made. ${goOn}` },
  ...more,
});

const logOf = (
  queue: readonly QueueItem[],
  { folder = PLACE, branch = BRANCH }: { folder?: string; branch?: string | null } = {},
): SessionLog => {
  const entries = {
    entry: (kind: string, body: object) => ({ kind, body }),
    change: (body: object) => ({ kind: 'session.state', body }),
  };
  const waiting = (): QueueItem[] => queue.filter(({ status }) => status === 'waiting');
  const state = (): object => ({ folder, branch });
  return { queue: () => queue, waiting, state, ...entries } as unknown as SessionLog;
};

test('of the message that says where it works, that is kept, and not that it is to go on', () => {
  expect(keep(logOf([]), item(), 'held')).toMatchObject({
    kind: 'queue',
    body: { id: item().id, status: 'held', message: { text: `${place} ${goByThePerson}` } },
  });
});

test.each([
  ['another message of Flux', item({ message: { text: `This is from Flux. ${goOn}` } }), {}],
  ['the same words of the person', item({ from: 'operator' }), {}],
  ['the same words in what is not of its work', item({ what: 'wake' }), {}],
  ['one about a folder it has left', item(), { folder: '/b' }],
  ['one in a session without a worktree', item(), { branch: null }],
  ['one without a text', item({ message: null }), {}],
])('of %s nothing is kept', (_, given, state) => {
  expect(keep(logOf([], state), given, 'held')).toBeUndefined();
});

test('a Stop holds it, and the person need not hear of that', () => {
  const drafts = turnEntries.stopping(logOf([item()]));
  expect(drafts.at(-1)).toMatchObject({
    kind: 'queue',
    body: { status: 'held', message: { text: `${place} ${goByThePerson}` } },
  });
  expect(drafts.filter(({ kind }) => kind === 'note')).toEqual([]);
});

const oursIn = (box: RunningBox, session: string): (string | undefined)[] =>
  box.queue(session).flatMap(({ from, message }) => (from === 'flux' ? [message?.text] : []));

test('a message in place of "carry on" leaves it as well', async () => {
  const out = { how: 'out', why: 'limit', reason: 'used up' } as const;
  const { box, asked, made } = await worktreeWorld([ask, { do: 'end-turn', as: out }]);
  const { session } = box.open('go');
  await box.until(() => asked.length === 1);
  made(PLACE);
  await box.until(() => box.state(session)?.folder === PLACE);
  expect(oursIn(box, session)).toEqual([expect.stringContaining(goOn)]);
  box.send(session, 'do this');
  expect(oursIn(box, session)).toEqual([`${place} ${goByThePerson}`]);
});
