import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { boxOf, fakeProgram } from '../../../test/fake-program.ts';
import { personAndRepo } from '../../../test/person-and-repo.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import { record } from '../record.ts';
import { SignInChangedError } from '../sign-in-changed-error.ts';
import { claudeLogIn } from './claude-log-in.ts';

const paying = 'ANTHROPIC_API_KEY';
const address = 'ANTHROPIC_BASE_URL';

test('Claude signs in to the new folder, with all held back that is not that account', async () => {
  const { home } = await personAndRepo({});
  const [folder, privateFolder] = [await tempFolder(), await tempFolder()];
  const env = {
    PATH: '/bin',
    HOME: home,
    BROWSER: 'firefox',
    CLAUDE_CONFIG_DIR: '/elsewhere',
    [paying]: 'made-up',
    [address]: 'https://example.invalid',
  };
  const place = { folder, accountFolder: folder, env };
  const command = await claudeLogIn(place, { program: fakeProgram, box: boxOf(), privateFolder });
  const [option = '', ...args] = command.args;
  expect(args).toEqual(['auth', 'login', '--claudeai']);
  expect(command.program).toBe(fakeProgram);
  expect(command.env).toMatchObject({ PATH: '/bin', BROWSER: 'true', CLAUDE_CONFIG_DIR: folder });
  expect(command.env).not.toHaveProperty(paying);
  expect(command.env).not.toHaveProperty(address);
  const file = option.slice('--settings='.length);
  const settings = record(JSON.parse(readFileSync(file, 'utf8')));
  expect(settings['env']).toMatchObject({ [paying]: '', [address]: '', BROWSER: 'true' });
  // Else a setting in that folder could make it ask for an API account.
  expect(settings['forceLoginMethod']).toBe('claudeai');
  await command.started();
  expect(existsSync(file)).toBe(false);
});

// A command that has ended, in a folder of its own, and the file in which the program says how it was asked.
const ended = async (code: string, signal?: AbortSignal) => {
  const { home } = await personAndRepo({});
  const folder = realpathSync(await tempFolder());
  const [privateFolder, asked] = [await tempFolder(), join(await tempFolder(), 'asked.json')];
  const env = {
    PATH: process.env['PATH'] ?? '',
    HOME: home,
    CLAUDE_CONFIG_DIR: '/elsewhere',
    CLAUDE_SECURESTORAGE_CONFIG_DIR: '/elsewhere',
    FAKE_ASKED: asked,
    FAKE_STATUS_CODE: code,
  };
  const how = { program: fakeProgram, box: boxOf(), privateFolder, ...(signal && { signal }) };
  const command = await claudeLogIn({ folder: home, accountFolder: folder, env }, how);
  await command.started();
  return { command, folder, privateFolder, asked };
};

test.each([
  ['0', true],
  ['1', false],
])(
  'Claude signs out again in that folder and in no other, and ends with %s',
  async (code, isOut) => {
    const { command, folder, privateFolder, asked } = await ended(code);
    expect(await command.undo(20_000)).toBe(isOut);
    expect(readdirSync(privateFolder)).toEqual([]);
    expect(JSON.parse(readFileSync(asked, 'utf8'))).toMatchObject({
      args: [expect.stringMatching(/^--settings=/u), 'auth', 'logout'],
      folder,
      env: { CLAUDE_CONFIG_DIR: folder, CLAUDE_SECURESTORAGE_CONFIG_DIR: folder },
    });
  },
);

test('nobody counts as signed out if the agent ends before that', async () => {
  const { command, privateFolder, asked } = await ended('0', AbortSignal.abort());
  expect(await command.undo(20_000)).toBe(false);
  expect(existsSync(asked)).toBe(false);
  expect(readdirSync(privateFolder)).toEqual([]);
});

test('it does not begin if what an organisation has set would sign in elsewhere', async () => {
  const [folder, privateFolder, managed] = [
    await tempFolder(),
    await tempFolder(),
    await tempFolder(),
  ];
  const settings = { env: { [address]: 'https://example.invalid' } };
  writeFileSync(join(managed, 'managed-settings.json'), JSON.stringify(settings));
  const place = { folder, accountFolder: folder, env: { PATH: '/bin', HOME: folder } };
  const box = boxOf(managed);
  await expect(claudeLogIn(place, { program: fakeProgram, box, privateFolder })).rejects.toThrow(
    SignInChangedError,
  );
  expect(readdirSync(privateFolder)).toEqual([]);
});
