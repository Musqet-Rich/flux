// @full-writes
import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';

import { ofKind } from '../test/entries-in.ts';
import { handUpdate } from '../test/hand-update.ts';
import { logFile } from '../test/log-file.ts';
import { runs } from '../test/runs.ts';
import { wholeBox } from '../test/whole-box.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';
import { lastAwake } from './away/last-awake.ts';
import { openBox } from './open-box.ts';

// The start after an update has something to say, and the ones after that do not (1-log, 3.4).

const { entries, kinds } = logFile;

// What a fluxd leaves that ends for an update in the middle of a turn: what it said of itself, of the turn, of
// the update and of the command for it, and the mark. Gives the command.
const leaveUpdate = async (folder: string, from: string, to: string): Promise<string> => {
  const box = await openBox(folder);
  const { store } = box.log;
  const [id, session] = [randomUUID(), `${box.id}-one`];
  const message = { text: 'x' };
  const turn = { id: randomUUID(), openedBy: 'message' } as const;
  const [said] = store.values('box.info');
  expect.assert(said !== undefined);
  const command = { id, to: box.id, name: 'box.update', args: {}, by: `app:${box.id}`, until: 1 };
  store.append([
    { kind: 'box.info', body: { ...said.body, version: from } },
    { kind: 'command', body: command },
    { kind: 'command.result', body: { id, state: 'started' } },
    {
      kind: 'session.created',
      session,
      body: { agent: 'claude', title: 'x', message, reportsTo: null },
    },
    {
      kind: 'session.state',
      session,
      term: 1,
      body: { run: 'working', since: 1, doing: 'turn', turn },
    },
    { kind: 'box.update', body: { state: 'restarting', version: to } },
  ]);
  box.close();
  const awake = lastAwake(folder);
  awake.write(entries(folder).at(-1)?.time ?? 0);
  awake.markUpdate(to);
  return id;
};

// The version of every fluxd that starts here.
const here = '0.0.0-dev';
const other = '3.9.9';

test.each([
  ['done', other, here, 'updated', 'done'],
  ['cut off before the switch', here, other, 'failed', 'failed'],
] as const)(
  'after an update that was %s a start says so and ends the turn that it cut, and the next ones write nothing',
  async (_, from, to, state, result) => {
    const { start, folder } = await wholeBox();
    const options = { ...runs(scriptedAgent(() => [])), update: handUpdate().here };
    const again = async (): Promise<void> => {
      await (await start(options)).close();
    };
    await again();
    const id = await leaveUpdate(folder, from, to);
    const left = kinds(folder);
    const { close } = await start(options);
    await expect
      .poll(() => ofKind(entries(folder), 'session.state').at(-1)?.body)
      .toMatchObject({ doing: 'none' });
    await close();
    const written = entries(folder);
    const [added = [], ...more] = kinds(folder).slice(left.length);
    expect(more).toEqual([]);
    // What this box is comes first, and how the update went before the sessions go on.
    expect(added.slice(0, 2)).toEqual(['box.info', 'box.update']);
    expect(added).toContain('turn.ended');
    expect(ofKind(written, 'box.info').at(-1)?.body.version).toBe(here);
    expect(ofKind(written, 'box.update').at(-1)?.body).toMatchObject({ state, version: to });
    const results = ofKind(written, 'command.result').filter(({ body }) => body.id === id);
    expect(results.at(-1)?.body).toMatchObject({ state: result });
    await again();
    await again();
    expect(entries(folder)).toEqual(written);
  },
  30_000,
);
