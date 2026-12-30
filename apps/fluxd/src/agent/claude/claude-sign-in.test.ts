import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { boxOf, fakeProgram as program } from '../../../test/fake-program.ts';
import { personAndRepo, type TheirSettings } from '../../../test/person-and-repo.ts';
import { filesIn, tempFolder } from '../../../test/temp-folder.ts';
import type { SignInFound } from '../agent.ts';
import { NoSignInAnswerError } from '../no-sign-in-answer-error.ts';
import { claudeSignIn } from './claude-sign-in.ts';
import { record } from '../record.ts';

interface Asked {
  readonly found: Promise<SignInFound>;
  readonly folder: string;
  readonly privateFolder: string;
  // How the program was asked.
  readonly how: () => Promise<Readonly<Record<string, unknown>>>;
}

const ask = async (
  status: string,
  env: Readonly<Record<string, string>> = {},
  settings: TheirSettings = {},
  more: { readonly program?: string; readonly withinMs?: number } = {},
): Promise<Asked> => {
  const { home, folder } = await personAndRepo(settings);
  const privateFolder = await tempFolder();
  const file = join(await tempFolder(), 'asked.json');
  const usual = { PATH: process.env['PATH'] ?? '', HOME: home };
  const found = claudeSignIn(
    { folder, env: { ...usual, FAKE_STATUS: status, FAKE_ASKED: file, ...env } },
    { program, box: boxOf(), privateFolder, withinMs: 20_000, ...more },
  );
  const how = async (): Promise<Readonly<Record<string, unknown>>> => {
    await found;
    return record(JSON.parse(await readFile(file, 'utf8')));
  };
  return { found, folder, privateFolder, how };
};

const subscription = JSON.stringify({
  loggedIn: true,
  authMethod: 'claude.ai',
  apiProvider: 'firstParty',
  // A key made at an API account's login can be kept beside a subscription.
  apiKeySource: '/login managed key',
  email: 'person@example.invalid',
  orgId: 'the-organisation',
  loginExpiresAt: '2027-01-02T03:04:05.000Z',
});
const api = JSON.stringify({
  loggedIn: true,
  authMethod: 'api_key',
  apiProvider: 'firstParty',
  apiKeySource: '/login managed key',
  loginExpiresAt: null,
});

test('a subscription is told with whose it is and until when', async () => {
  const { found } = await ask(subscription);
  expect(await found).toEqual({
    pays: 'subscription',
    account: {
      pays: 'subscription',
      email: 'person@example.invalid',
      organisation: 'the-organisation',
      signedInUntil: Date.UTC(2027, 0, 2, 3, 4, 5),
    },
    others: [],
  });
});

test('an API account is one too, and has no end', async () => {
  const { found } = await ask(api);
  expect(await found).toEqual({ pays: 'api', account: { pays: 'api' }, others: [] });
});

test('nobody signed in is an answer', async () => {
  const { found } = await ask('{"loggedIn":false,"authMethod":"claude.ai"}');
  expect(await found).toEqual({ pays: 'nobody', others: [] });
});

const firstParty = { loggedIn: true, apiProvider: 'firstParty' };
test.each([
  { ...firstParty, authMethod: 'api_key', apiKeySource: 'ANTHROPIC_API_KEY' }, // secrets-allow: a name
  { ...firstParty, authMethod: 'third_party' },
  { ...firstParty, authMethod: 'oauth_token', apiKeySource: '/login managed key' },
  // These say it is a subscription, and something else as well.
  { ...firstParty, authMethod: 'claude.ai', apiKeySource: 'ANTHROPIC_API_KEY' }, // secrets-allow: a name
  { ...firstParty, authMethod: 'claude.ai', apiProvider: 'bedrock' },
  { loggedIn: true, authMethod: 'claude.ai' },
])('a sign-in that is no account is not known to be one: %j', async (status) => {
  const { found } = await ask(JSON.stringify(status));
  expect(await found).toEqual({ pays: 'unknown', others: [] });
});

test('a good answer from a program that then fails names no account', async () => {
  const { found } = await ask(subscription, { FAKE_STATUS_CODE: '3' });
  expect(await found).toEqual({ pays: 'unknown', others: [] });
});

test('a subscription is one also when no key is named, or none', async () => {
  const plain = { ...firstParty, authMethod: 'claude.ai' };
  const answers = [plain, { ...plain, apiKeySource: 'none' }];
  const all = await Promise.all(answers.map((status) => ask(JSON.stringify(status))));
  const found = await Promise.all(all.map((each) => each.found));
  expect(found).toMatchObject([{ pays: 'subscription' }, { pays: 'subscription' }]);
});

test.each(['', 'not JSON, with a hidden part', '{"loggedIn":"yes"}', '[]'])(
  'without a clear answer nothing may be sent: %j',
  async (status) => {
    const { found, privateFolder } = await ask(status);
    await expect(found).rejects.toThrow(NoSignInAnswerError);
    await expect(found).rejects.not.toThrow('hidden');
    expect(await filesIn(privateFolder)).toEqual([]);
  },
);

test.each([{ program: '/nowhere/claude' }, { withinMs: 1 }])(
  'a program that does not answer is no answer: %j',
  async (more) => {
    const { found } = await ask(subscription, {}, {}, more);
    await expect(found).rejects.toThrow(NoSignInAnswerError);
  },
);

test('a program that cannot be started is no answer, and nothing of the environment is told', async () => {
  const proxy = 'http://user:hidden@proxy.example\0'; // secrets-allow: made up
  const { found, privateFolder } = await ask(
    subscription,
    {},
    { person: { env: { HTTPS_PROXY: proxy } } },
  );
  await expect(found).rejects.toThrow(new NoSignInAnswerError());
  expect(await filesIn(privateFolder)).toEqual([]);
});

test('the account is asked for with all else held back, and is told beside it', async () => {
  const { found, how, folder, privateFolder } = await ask(
    subscription,
    { ANTHROPIC_API_KEY: 'hidden', CLAUDE_CONFIG_DIR: '/other' }, // secrets-allow: made up
    { repo: { apiKeyHelper: 'touch ran' } },
  );
  expect(await found).toMatchObject({
    pays: 'api',
    account: { pays: 'subscription' },
    others: [{ name: 'ANTHROPIC_API_KEY' }, { name: 'apiKeyHelper', from: 'repo' }],
  });
  const asked = await how();
  const quiet = { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' };
  expect(asked['args']).toEqual([expect.any(String), 'auth', 'status', '--json']);
  expect(String(asked['folder'])).toContain(folder);
  expect(asked['env']).toMatchObject(quiet);
  expect(asked['env']).not.toHaveProperty('ANTHROPIC_API_KEY');
  expect(asked['env']).not.toHaveProperty('CLAUDE_CONFIG_DIR');
  expect(JSON.parse(String(asked['settings']))).toMatchObject({
    apiKeyHelper: '',
    env: { ANTHROPIC_API_KEY: '', ...quiet },
  });
  expect(await filesIn(privateFolder)).toEqual([]);
});
