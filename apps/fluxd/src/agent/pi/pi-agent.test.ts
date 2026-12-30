import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { open } from '../../../test/running-agent.ts';
import { type SmallPi, smallPi } from '../../../test/small-pi.ts';
import { filesIn, tempFolder } from '../../../test/temp-folder.ts';
import type { Agent } from '../agent.ts';
import { NoHistoryError } from '../no-history-error.ts';
import { SessionRunningError } from '../session-running-error.ts';
import { piAgent } from './pi-agent.ts';

const session = '00000000-0000-4000-8000-000000000001';
const PATH = process.env['PATH'] ?? '';

interface World {
  readonly agent: Agent;
  readonly folder: string;
  readonly started: () => Promise<{ readonly args: string[]; readonly env: object }[]>;
}

const world = async (pi?: SmallPi): Promise<World> => {
  const folder = await realpath(await tempFolder());
  const program = await smallPi(folder, pi);
  await mkdir(join(folder, 'private'));
  const agent = piAgent({
    program,
    histories: join(folder, 'histories'),
    privateFolder: join(folder, 'private'),
    log: () => {},
  });
  const started: World['started'] = async () =>
    (await readFile(`${program}.started`, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { args: string[]; env: object });
  return { agent, folder, started };
};

const start = (folder: string): object => ({ session, folder, model: 'default', env: { PATH } });

test('a check runs as nobody, in folders that are gone after it', async () => {
  const { agent, folder, started } = await world();
  expect(await agent.check({ PATH, SECRET: 'made up' })).toEqual({
    usable: true,
    version: '1.12.0',
    tested: true,
    offers: { version: '1.12.0', models: [] },
  });
  const [, tried] = await started();
  const inside = expect.stringContaining(join(folder, 'private', 'check-')) as string;
  expect(tried?.env).toEqual({ HOME: inside, PI_CODING_AGENT_DIR: inside });
  expect(await filesIn(join(folder, 'private'))).toEqual([]);
});

test('it says how a version stands to those that Flux was tested with', async () => {
  const { agent } = await world();
  const range = { oldest: '1.12.0', newest: '1.12.0' };
  expect(agent.testedWith?.('1.12.0')).toEqual({ ...range, is: 'tested' });
  expect(agent.testedWith?.('1.99.0')).toEqual({ ...range, is: 'newer' });
});

test.each([
  ['another version', { version: '1.99.0' }, { usable: true, version: '1.99.0', tested: false }],
  [
    'another program',
    { version: 'pi 3.14' },
    { usable: false, reason: expect.stringMatching(/another program/u) as string },
  ],
  [
    'one that fails',
    { version: '', code: 1 },
    { usable: false, reason: expect.stringMatching(/does not start/u) as string },
  ],
  [
    'one that lacks something',
    { lacks: 'clear_queue' },
    {
      usable: false,
      reason: expect.stringMatching(
        /Pi 1\.12\.0 does not do all .*Unknown command: clear_queue/u,
      ) as string,
    },
  ],
  [
    // The reason goes to every box and app.
    'one whose words name a folder and an address',
    {
      lacks: 'clear_queue',
      says: 'No /home/ann/x.json or https://ann.example/y here\nat ann (z.js)',
    },
    {
      usable: false,
      reason: 'Pi 1.12.0 does not do all that Flux needs: the agent refused: No … or … here.',
    },
  ],
])('a check of %s', async (_, pi, found) => {
  const { agent } = await world(pi);
  expect(await agent.check({ PATH })).toMatchObject(found);
});

test('a check of one that is gone', async () => {
  const folder = await tempFolder();
  const agent = piAgent({
    program: join(folder, 'pi'),
    histories: folder,
    privateFolder: folder,
    log: () => {},
  });
  expect(await agent.check({ PATH })).toMatchObject({
    usable: false,
    reason: 'Pi is not where it was when fluxd started.',
  });
});

test('its sign-ins are its own matter', async () => {
  const { agent } = await world();
  expect(await agent.signIn({ folder: '/', env: {} })).toEqual({
    pays: 'unknown',
    isItsOwn: true,
    others: [],
  });
  await expect(agent.renewHistory({ session, env: {} })).resolves.toBeUndefined();
});

test('the tools of Flux are given for one start, and nothing stays of them', async () => {
  const { agent, folder, started } = await world();
  const list = [{ name: 'flux_open', about: 'Opens work', input: { type: 'object' } }];
  const tools = { list, call: () => Promise.reject(new Error('not called')) };
  const running = await open(agent, { ...start(folder), tools });
  const args = (await started()).flatMap((one) => one.args);
  expect(args).toEqual([
    '--mode',
    'rpc',
    '--session-dir',
    join(folder, 'histories', session, 'history'),
    '--session-id',
    session,
    '--extension',
    expect.stringMatching(/private\/start-.*\/flux-tools\.mjs$/u),
  ]);
  expect(await readFile(String(args.at(-1)), 'utf8')).toContain('"name":"flux_open"');
  await running.session.end();
  await expect.poll(() => filesIn(join(folder, 'private'))).toEqual([]);
});

test('a history is gone on with where it is, and copied for another folder', async () => {
  const { agent, folder, started } = await world();
  const histories = join(folder, 'histories', session, 'history');
  await mkdir(histories, { recursive: true });
  const path = join(histories, '2026_x.jsonl');
  await writeFile(path, `${JSON.stringify({ type: 'session', cwd: folder })}\n`);
  const here = await open(agent, { ...start(folder), resume: true });
  await here.session.end();
  const there = await open(agent, { ...start(join(folder, 'private')), resume: true });
  await there.session.end();
  const all = await started();
  expect(all.map(({ args }) => args.slice(4))).toEqual([
    ['--session', path],
    ['--fork', path],
  ]);
});

test('a session runs once at a time, and one without a history cannot go on', async () => {
  const { agent, folder } = await world();
  await expect(open(agent, { ...start(folder), resume: true })).rejects.toThrow(NoHistoryError);
  const running = await open(agent, start(folder));
  await expect(open(agent, start(folder))).rejects.toThrow(SessionRunningError);
  await running.session.end();
  const again = await open(agent, start(folder));
  await again.session.end();
});

test('a session says which version runs, as the last check found it', async () => {
  const { agent, folder } = await world({ version: '1.99.0' });
  await agent.check({ PATH });
  const { session: running } = await open(agent, start(folder));
  expect(running.offers.version).toBe('1.99.0');
  await running.end();
});

test('nothing starts once fluxd ends', async () => {
  const { agent, folder } = await world();
  agent.close();
  await expect(open(agent, start(folder))).rejects.toMatchObject({ name: 'AgentGoneError' });
});
