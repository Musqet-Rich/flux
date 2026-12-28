import { randomUUID } from 'node:crypto';
import { chmod, mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../../test/temp-folder.ts';
import { HistoryUnreadableError } from '../history-unreadable-error.ts';
import { claudeHistory } from './claude-history.ts';
import { deadLink } from './dead-link.ts';

const session = randomUUID();

test.each([
  ['the account folder', 'account'],
  ['the folder of all projects', 'account/projects'],
  ['the folder of a project', 'account/projects/a'],
  ['the history', `account/projects/a/${session}.jsonl`],
])('a link to nowhere in place of %s is not a missing history, and is named', async (_, place) => {
  const base = await tempFolder();
  const link = join(base, place);
  await mkdir(join(link, '..'), { recursive: true });
  await symlink(join(base, 'not', 'mounted'), link);
  const accountFolder = join(base, 'account');
  const reading = claudeHistory.read({ session, accountFolder, env: {} });
  await expect(reading).rejects.toThrow(new HistoryUnreadableError(session, link));
  await expect(reading).rejects.toThrow(`the link ${link} leads nowhere`);
});

test('what is simply missing, or reached by a good link, leads somewhere', async () => {
  const base = await tempFolder();
  await mkdir(join(base, 'real'));
  await writeFile(join(base, 'file'), '');
  await symlink(join(base, 'real'), join(base, 'link'));
  const paths = ['link', 'link/missing/deep', 'file/below', 'missing'];
  expect(await Promise.all(paths.map((path) => deadLink(join(base, path))))).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});

test('what cannot be looked at is an error', async () => {
  const base = await tempFolder();
  await mkdir(join(base, 'closed'));
  await chmod(join(base, 'closed'), 0);
  await expect(deadLink(join(base, 'closed', 'x'))).rejects.toThrow('EACCES');
  await chmod(join(base, 'closed'), 0o700);
});
