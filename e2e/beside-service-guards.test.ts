import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { serviceCommand } from './test/beside/service-command.ts';
import { tellWhy } from './test/beside/tell-why.ts';
import { v2Environment } from './test/beside/v2-environment.ts';
import { v2ServiceCommand } from './test/beside/v2-service-command.ts';
import { emptyFolder } from './test/empty-folder.ts';

// What keeps the test with both services (`beside-services-macos.test.ts`) away from a V2 that somebody
// uses, and its log free of what is secret. Nothing is started here.

const github = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' };

await test('a command for a service is not even started elsewhere', () => {
  const ran: string[] = [];
  const run = (program: string): { status: number; said: string } => {
    ran.push(program);
    return { status: 0, said: '' };
  };
  const on = (env: Record<string, string>): unknown =>
    serviceCommand('launchctl', [], {}, { machine: { platform: 'darwin', env }, run });
  assert.throws(() => on({}), /only on a Mac of GitHub/u);
  assert.deepEqual(ran, []);
  on(github);
  assert.deepEqual(ran, ['launchctl']);
});

await test('a command for a service that does not end is ended, and named', () => {
  const machine = { platform: 'darwin', env: github };
  const args = ['-e', "require('node:net').createServer().listen(0, '127.0.0.1')"];
  const act = (): unknown => serviceCommand(process.execPath, args, {}, { machine, limit: 300 });
  assert.throws(act, /createServer.*: spawnSync .* ETIMEDOUT$/u);
});

type Led = Promise<{ address: string }[]>;
const here = (): Led => Promise.resolve([{ address: '127.0.0.1' }, { address: '::1' }]);
const nowhere = (): Led => Promise.reject(new TypeError('no such name'));
const oneElsewhere = (name: string): Led =>
  name === 'fluxagent.me'
    ? Promise.resolve([{ address: '127.0.0.1' }, { address: '2001:db8::1' }])
    : here();
const toNothing = (): Led => Promise.resolve([]);

await test('V2 is installed as a service only where nothing of it leads outside', async (t) => {
  const folder = await emptyFolder(t);
  // It has no other home than that of the user.
  const env: Record<string, string> = {
    HOME: homedir(),
    FLUX_DATA_DIR: join(folder, 'home/.flux'),
    FLUX_REPOS_DIR: join(folder, 'home/repos'),
    FLUX_CLAUDE: join(folder, 'programs/claude'),
    FLUX_RELAY_URL: 'http://127.0.0.1:49152',
  };
  const why = (
    given: Record<string, string>,
    find: (name: string) => Led = here,
  ): Promise<string[]> => v2Environment.whyNoService(folder, given, find);
  assert.deepEqual(await why(env), []);
  await Promise.all(
    Object.keys(env).map(async (name) => {
      const { [name]: _, ...others } = env;
      assert.equal((await why(others)).length, 1, `${name} is missing`);
      assert.equal((await why({ ...env, [name]: '/elsewhere' })).length, 1, `${name} is elsewhere`);
    }),
  );
  assert.deepEqual(await why(env, oneElsewhere), ['fluxagent.me does not lead to this machine']);
  assert.equal((await why(env, nowhere)).length, 2);
  assert.equal((await why(env, toNothing)).length, 2);
});

await test('the command of V2 for its service is not started before all of that was looked at', async (t) => {
  const v2 = { folder: await emptyFolder(t), daemon: 'none', env: {} };
  await assert.rejects(v2ServiceCommand(v2, 'install'), /^TypeError: V2 is not started: /u);
  await assert.rejects(v2ServiceCommand(v2, 'uninstall'), /^TypeError: V2 is not started: /u);
});

await test('what a public log is told has no link, no digits and no key', () => {
  const secret = 'Ab3-'.repeat(11);
  const said = tellWhy.cleaned(
    `open http://127.0.0.1:4911/#${secret} or 123456, 123 456 and ${secret}. pid = 47110`,
  );
  assert.equal(said, 'open (a link) or (digits), (digits) and (something long). pid = 47110');
});

await test('nor digits as a screen reader has them, nor a link without its address', () => {
  const [key, secret] = ['Ab3_'.repeat(11).slice(0, 43), 'Zz9-'.repeat(6).slice(0, 22)];
  const said = tellWhy.cleaned(`123456\n1 2 3 4 5 6 and "#${key}.${secret}"`);
  assert.equal(said, '(digits)\n(digits) and "#(a link)"');
  // Numbers of processes stay.
  assert.equal(tellWhy.cleaned('47110     1 47110 Ss'), '47110     1 47110 Ss');
});

const fails = (): Promise<void> => Promise.reject(new TypeError('the first, with 123456'));
const tell = (folder: string): string => `${folder} has 654321`;
const cannot = (): never => {
  throw new TypeError('no list, but 123456');
};

await test('if the test fails, all that is told is cleaned, and the first fault is the one that counts', async () => {
  const printed: string[] = [];
  const print = (text: string): void => void printed.push(text);
  const isFirst = /^TypeError: TypeError: the first, with \(digits\)\n/u;
  await assert.rejects(tellWhy.orTell('it', 60_000, fails, { tell, print }), isFirst);
  assert.deepEqual(printed, ['it has (digits)']);

  await assert.rejects(tellWhy.orTell('it', 60_000, fails, { tell: cannot, print }), isFirst);
  assert.match(printed[1] ?? '', /^the rest cannot be told: TypeError: no list, but \(digits\)\n/u);

  const { promise: never } = Promise.withResolvers<void>();
  const late = tellWhy.orTell('it', 10, () => never, { tell, print });
  await assert.rejects(late, /it was not through after 0\.01 seconds/u);
  assert.equal(printed.length, 3);
});
