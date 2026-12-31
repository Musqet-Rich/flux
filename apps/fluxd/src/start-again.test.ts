// @full-writes
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { fluxdAtRelay, fluxdProgram } from '../test/fluxd-program.ts';
import { logFile } from '../test/log-file.ts';
import { runs } from '../test/runs.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { wholeBox } from '../test/whole-box.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';
import { logs } from './log/test/logs.ts';
import { openBox } from './open-box.ts';

// What a fluxd leaves that ends soon after its start, and is started again and again (1-log, 3.4).

const name = (): Promise<string> => Promise.resolve('Harbour');

// All of them write to a real disk and start many times.
const patience = 90_000;

const { entries, kinds } = logFile;

test(
  'killed right after each start, the later ones leave nothing, and the log of the first stays',
  async () => {
    const home = await tempFolder();
    const folder = join(home, 'data');
    const start = async (): Promise<void> => {
      const { child, until, ended } = fluxdProgram(home, folder);
      await until('data folder');
      child.kill('SIGKILL');
      await ended;
    };
    // The first may be killed before it has looked for its agents, so the second can have news.
    await start();
    const first = entries(folder);
    await start();
    const before = entries(folder);
    await start();
    await start();
    expect(before.slice(0, first.length)).toEqual(first);
    expect(entries(folder)).toEqual(before);
  },
  patience,
);

test(
  'each start that fails says why at the terminal, also when it is for another reason',
  async () => {
    const home = await tempFolder();
    // Too long for the socket of the terminal, which comes after everything else.
    const folder = join(home, 'a'.repeat(100));
    const start = (relay = 'http://127.0.0.1:9'): Promise<{ code: number | null; error: string }> =>
      fluxdAtRelay(home, folder, relay).ended;
    expect(await start()).toMatchObject({ code: 1, error: expect.stringContaining('too long') });
    const left = entries(folder);
    expect(await start()).toMatchObject({ code: 1, error: expect.stringContaining('too long') });
    expect(await start('relay.example.com')).toMatchObject({
      code: 1,
      error: expect.stringContaining('no address of a relay'),
    });
    expect(await start()).toMatchObject({ code: 1, error: expect.stringContaining('too long') });
    expect(left.length).toBeGreaterThan(0);
    expect(entries(folder)).toEqual(left);
  },
  patience,
);

test(
  'a start that finds a turn that was cut off leaves its record, in a log that begins as each does',
  async () => {
    const { start, folder } = await wholeBox();
    const agent = runs(scriptedAgent(() => []));
    await (await start(agent)).close();
    await (await start(agent)).close();
    const before = kinds(folder);
    // What a fluxd leaves that is killed in the middle of a turn.
    const box = await openBox(folder);
    const session = `${box.id}-one`;
    const turn = { id: '5d0f1c2e-7a4b-4c3d-8e9f-0a1b2c3d4e5f', openedBy: 'message' } as const;
    const body = { agent: 'claude', title: 'x', message: { text: 'x' }, reportsTo: null };
    const state = { run: 'working', since: 1, doing: 'turn', turn } as const;
    box.log.store.append([
      { kind: 'session.created', session, body },
      { kind: 'session.state', session, term: 1, body: state },
    ]);
    box.close();
    const cut = kinds(folder);
    expect(cut).toHaveLength(before.length + 1);
    await (await start(agent)).close();
    const after = kinds(folder);
    expect(after.slice(0, cut.length)).toEqual(cut);
    expect(after).toHaveLength(cut.length + 1);
    expect(after.at(-1)?.[0]).toBe('box.info');
    expect(after.at(-1)).toContain('turn.ended');
  },
  patience,
);

test(
  'a start that mends the log leaves its record, also if what was damaged is what this box said',
  async () => {
    const { start, folder } = await wholeBox();
    const before = kinds(folder).length;
    logs.edit(folder, "UPDATE entries SET text = '{' WHERE seq = 1");
    // Working everything out again finds it, as after an update of fluxd.
    logs.edit(folder, 'UPDATE d_made_by SET version = 0');
    await (await start()).close();
    const box = await openBox(folder);
    const { damaged, lost } = box.log.store.odd();
    const said = box.log.store.values('box.info');
    box.close();
    expect({ damaged, lost }).toEqual({ damaged: 0, lost: before });
    expect(said).toHaveLength(1);
  },
  patience,
);

test(
  'a start that has something else to say, here another name, leaves its record',
  async () => {
    const { start, folder } = await wholeBox();
    const before = kinds(folder);
    await (await start({ name })).close();
    await (await start({ name })).close();
    expect(kinds(folder)).toEqual([...before, ['box.info']]);
    expect(entries(folder).at(-1)?.body).toMatchObject({ name: 'Harbour' });
  },
  patience,
);
