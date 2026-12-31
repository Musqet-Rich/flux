import type { QueueItem, SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { bareBox } from '../../test/bare-box.ts';
import { BOX } from '../../test/box-log.ts';
import { runningBox } from '../../test/running-box.ts';
import type { Draft } from '../log/log-store.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { clearEntries } from './clear-entries.ts';
import { sessionLog } from './session-log.ts';

const repo = { remote: 'example.invalid/team/web' };
const message = (status: 'waiting' | 'held'): QueueItem => ({
  id: 'two',
  from: 'operator',
  mode: 'queue',
  status,
  message: { text: 'two' },
});

// What a clear writes for a session that stands like this, while nothing of it runs.
const cleared = async (
  state: Partial<SessionState>,
  ...queue: readonly QueueItem[]
): Promise<Draft['body'] | undefined> => {
  const box = await runningBox(scriptedAgent(() => []));
  const { session } = box.open('one');
  await box.turns(session, 1);
  await box.sessions.close();
  const log = sessionLog({ box: BOX, log: box.store, now: () => 1000 }, session);
  box.store.append([...queue.map((item) => log.entry('queue', item)), log.change(state)]);
  return clearEntries({ log: box.store, notes: bareBox.notes }, log, {
    id: 'new',
    after: 'last',
  }).at(-1)?.body;
};

test('nothing stays of what the agent held, and of what was to be done with that', async () => {
  const state = {
    context: 90_000,
    contextCompacted: 60_000,
    compactAt: { at: 110_000, setting: 100_000, why: 'room' },
    afterTurn: { compact: { keep: 'the plan' }, worktree: { repo, branch: 'topic' } },
  } as const;
  expect(await cleared(state)).toMatchObject({
    context: null,
    contextCompacted: null,
    compactAt: null,
    afterTurn: null,
  });
});

test('with work that was cut off, a held message is what the session waits with', async () => {
  const state = { run: 'needs_you', why: 'cut' } as const;
  expect(await cleared(state, message('held'))).toMatchObject({ run: 'needs_you', why: 'held' });
  expect(await cleared(state, message('waiting'))).toMatchObject({ run: 'finished', why: null });
});

test('who pays is still to be said, as long as a message waits for that', async () => {
  const state = { run: 'waiting_for_account', why: 'no_account' } as const;
  expect(await cleared(state, message('waiting'))).not.toHaveProperty('why');
  expect(await cleared(state)).toMatchObject({ run: 'finished', why: null });
});

test('one that was opened for a worktree still needs it', async () => {
  const state = { run: 'needs_you', why: 'worktree_failed' } as const;
  expect(await cleared({ ...state, repo, folder: null })).not.toHaveProperty('why');
  expect(await cleared({ ...state, repo })).toMatchObject({ run: 'finished', why: null });
});
