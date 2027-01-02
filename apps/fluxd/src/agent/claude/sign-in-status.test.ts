import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { boxOf, fakeProgram as program } from '../../../test/fake-program.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import { type SignInStatus, signInStatus } from './sign-in-status.ts';

const named = '{"oauthAccount":{"emailAddress":"person@example.invalid"}}';

// `kept`: what Claude has written down at the person's home.
const ask = async (status: string, hasKeychain: boolean, kept: string): Promise<SignInStatus> => {
  const [HOME, folder, privateFolder] = [
    await tempFolder(),
    await tempFolder(),
    await tempFolder(),
  ];
  await writeFile(join(HOME, '.claude.json'), kept);
  const env = {
    PATH: process.env['PATH'] ?? '',
    HOME,
    FAKE_STATUS: status,
    FAKE_ASKED: join(privateFolder, 'asked.json'),
  };
  return signInStatus(
    { folder, env },
    { program, box: boxOf(), privateFolder, withinMs: 20_000, hasKeychain },
  );
};

const no = '{"loggedIn":false}';

test('no is in doubt if a keychain may not have answered, and nothing else of it is told', async () => {
  expect(await ask(no, true, named)).toEqual({ signedIn: false, isUnsure: true });
});

test.each([
  ['somebody signed out', true, '{}'],
  ['the sign-in is in a file', false, named],
])('no is no if %s', async (_, hasKeychain, kept) => {
  expect(await ask(no, hasKeychain, kept)).toEqual({ signedIn: false });
});

test('yes is never in doubt', async () => {
  const yes = '{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty"}';
  expect(await ask(yes, true, named)).toEqual({
    signedIn: true,
    account: { pays: 'subscription' },
  });
});
