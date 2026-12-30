import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { runningBox } from '../../test/running-box.ts';
import { REPO } from '../../test/worktree-world.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { sessionLog } from './session-log.ts';
import { worktreeDue } from './worktree-due.ts';

const OTHER = 'other-box'.padEnd(22, '_');
const repo = { remote: REPO };
const askedFor = { folder: '/old', afterTurn: { move: null, worktree: { repo, branch: null } } };
const ended = (how: 'finished' | 'failed' | 'stopped'): object => ({
  run: 'finished',
  doing: 'none',
  turn: { id: 't1', openedBy: 'message', ended: 1000, how },
});
test.each([
  ['a turn that ended', { ...askedFor, ...ended('finished') }, BOX, true],
  ['one that failed', { ...askedFor, ...ended('failed') }, BOX, true],
  ['a Stop', { ...askedFor, ...ended('stopped') }, BOX, false],
  ['a turn that ended, on another box', { ...askedFor, ...ended('finished') }, OTHER, false],
  ['it began', { ...askedFor, ...ended('finished'), doing: 'worktree' }, BOX, false],
  ['a turn that asked for nothing', { folder: '/old', ...ended('finished') }, BOX, false],
])(
  'after %s an agent with an unread steer has to leave, or not',
  async (_, state, owner, isAwaited) => {
    const box = await runningBox(scriptedAgent(() => []));
    const session = `${BOX}-s1`;
    const position = { log: box.store.log, seq: 1 };
    box.store.append([
      { kind: 'session.state', session, term: 1, body: state },
      { kind: 'session.owner', session, term: 2, body: { box: owner, how: 'taken', position } },
    ]);
    const log = sessionLog({ box: BOX, log: box.store, now: () => 1000 }, session);
    expect(worktreeDue.isAwaited(log)).toBe(isAwaited);
  },
);
