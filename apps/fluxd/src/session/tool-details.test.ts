// @full-writes
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import { ended, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { toolsIn, wholeDetail } from '../../test/whole-detail.ts';
import type { AgentEvent } from '../agent/agent.ts';
import { Details } from '../details/details.ts';

const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
const input = { command: 'ls -l', description: 'Lists' };
const started = (id: string, within?: string): AgentEvent => ({
  kind: 'tool-started',
  id,
  tool: 'Bash',
  input,
  ...(within !== undefined && { within }),
});
const over = (id: string, failed = false): AgentEvent => ({
  kind: 'tool-ended',
  id,
  output: `out of ${id}`,
  failed,
});

let details: Details;

beforeEach(async () => {
  details = new Details(join(await tempFolder(), 'details.db'), () => {});
  onTestFinished(() => {
    details.close();
  });
});

test('all tools of a turn are kept, those of a subagent too, as many as its end counts', async () => {
  const { agent, gave, tell } = handAgent();
  const box = await runningBox(agent, { details });
  const { session, id } = box.open('hello');
  await gave(1);
  tell(opened, started('a'), started('b', 'a'), over('b', true));
  const turn = await box.running(session);
  const kept = { name: 'Bash', title: 'ls -l' };
  expect(toolsIn(details, turn)).toEqual([
    { ...kept, id: 'a', state: 'running' },
    { ...kept, id: 'b', state: 'failed' },
  ]);
  tell(started('c'), over('a'), ended([id]));
  await box.turns(session, 1);
  expect(toolsIn(details, turn).map(({ state }) => state)).toEqual(['done', 'failed', 'failed']);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ turn, tools: 3 }]);
  expect(wholeDetail(details, 'text', 'a')).toBe('command: ls -l\ndescription: Lists\n\nout of a');
  expect(details.sessions()).toEqual([session]);
});

test('a subagent that goes on after its turn says how its calls went', async () => {
  const { agent, gave, tell } = handAgent();
  const box = await runningBox(agent, { details });
  const { session, id } = box.open('hello');
  await gave(1);
  tell(opened, started('task'), over('task'), started('a', 'task'), started('b', 'task'));
  const first = await box.running(session);
  tell(ended([id]));
  await box.turns(session, 1);
  const states = (turn: string): string[] => toolsIn(details, turn).map(({ state }) => state);
  expect(states(first)).toEqual(['done', 'failed', 'failed']);
  // Between two turns, and in the next one.
  tell(over('a'));
  expect(states(first)).toEqual(['done', 'done', 'failed']);
  box.send(session, 'more');
  await gave(2);
  tell(opened, started('c'), over('b'));
  const second = await box.running(session);
  expect(states(first)).toEqual(['done', 'done', 'done']);
  expect(states(second)).toEqual(['running']);
  expect(wholeDetail(details, 'text', 'b')).toContain('out of b');
});

test('a tool that ran when fluxd was gone is not left running', async () => {
  const hand = handAgent();
  const box = await runningBox(hand.agent, { details });
  const { session } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, started('a'));
  const turn = await box.running(session);
  await box.sessions.close();
  // As if it had been killed before that was written.
  const again = await runningBox(handAgent().agent, { in: box.folder, details });
  await again.turns(session, 1);
  expect(toolsIn(details, turn)).toMatchObject([{ id: 'a', state: 'failed' }]);
});
