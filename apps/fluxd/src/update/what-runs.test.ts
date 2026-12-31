import type { SessionState } from '@flux/protocol';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import { BOX, type BoxLog, boxLog } from '../../test/box-log.ts';
import { hereWith } from '../../test/here-with.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { whatRuns } from './what-runs.ts';

const minute = 60_000;
const time = 1_800_000_000_000;
const session = `${BOX}-one`;
const { agents } = hereWith(scriptedAgent(() => []));

let log: BoxLog;
beforeEach(async () => {
  log = boxLog(await tempFolder(), () => time);
  onTestFinished(log.store.close);
});

const runs = (state: Partial<SessionState>, more: Partial<Parameters<typeof whatRuns>[0]> = {}) => {
  const created = { agent: 'claude', title: 'A title', message: { text: 'hello' } };
  const body = { run: 'working', doing: 'none', ...state } as const;
  log.store.append([
    { kind: 'session.created', session, body: created },
    { kind: 'session.state', session, term: 1, body },
  ]);
  return whatRuns({ box: BOX, log: log.store, now: () => time, agents, ...more });
};
const work = (since?: number) => [{ id: 'b1', title: 'a server', since }];

test.each(['turn', 'compact', 'stop'] as const)('it waits for a `%s`', (doing) => {
  expect(runs({ doing })).toEqual([session]);
});

test.each<[string, Partial<SessionState>]>([
  ['nothing', {}],
  ['a worktree, which is made anew', { doing: 'worktree' }],
  [
    'what was left running half an hour ago',
    {
      background: work(time - 90 * minute),
      turn: { id: 't', openedBy: 'message', ended: time - 30 * minute },
    },
  ],
  ['what nobody knows the time of', { background: work() }],
])('it does not wait for %s', (_, state) => {
  expect(runs(state)).toEqual([]);
});

test.each([
  ['after the last turn', time - 29 * minute, time - 90 * minute],
  ['after it began', time - 90 * minute, time - 29 * minute],
])('it waits for what was left running, for half an hour %s', (_, ended, since) => {
  expect(runs({ background: work(since), turn: { id: 't', openedBy: 'message', ended } })).toEqual([
    session,
  ]);
});

test('it does not wait for a session that another box has taken over', () => {
  expect(runs({ doing: 'turn' })).toEqual([session]);
  const position = { log: log.store.log, seq: 1000 };
  const owner = { box: 'other-box'.padEnd(22, '_'), how: 'taken', position } as const;
  log.store.append([{ kind: 'session.owner', session, term: 2, body: owner }]);
  expect(whatRuns({ box: BOX, log: log.store, now: () => time, agents })).toEqual([]);
});

test('it does not wait for a session whose agent is not on this box', () => {
  expect(runs({ doing: 'turn' }, { agents: new Map() })).toEqual([]);
});
