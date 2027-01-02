import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../../test/temp-folder.ts';
import { namesAccount } from './names-account.ts';

const homeWith = async (text?: string): Promise<string> => {
  const home = await tempFolder();
  if (text !== undefined) await writeFile(join(home, '.claude.json'), text);
  return home;
};

test.each([
  ['{"oauthAccount":{"emailAddress":"person@example.invalid"}}', true],
  ['{"numStartups":3}', false],
  ['{"oauthAccount":null}', false],
  ['{"oauthAccount":{}}', false],
  // Claude is writing it at this moment.
  ['{"oauthAcc', true],
  ['', true],
  [undefined, false],
])('of %j it is known whether an account is written down there', async (text, is) => {
  expect(await namesAccount({ env: { HOME: await homeWith(text) } })).toBe(is);
});

test('an account with a folder of its own has it in there', async () => {
  const HOME = await homeWith('{"oauthAccount":{"emailAddress":"person@example.invalid"}}');
  const accountFolder = await homeWith('{}');
  expect(await namesAccount({ env: { HOME }, accountFolder })).toBe(false);
});

test('what cannot be read, and a home that is not known, leave it open', async () => {
  const HOME = await homeWith('{}');
  await chmod(join(HOME, '.claude.json'), 0o000);
  expect(await namesAccount({ env: { HOME } })).toBe(true);
  expect(await namesAccount({ env: {} })).toBe(true);
});
