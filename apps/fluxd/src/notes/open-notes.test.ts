import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { openNotes } from './open-notes.ts';

test('an agent can write its notes at once, and nobody else of this computer reads them', async () => {
  const data = await tempFolder();
  const path = openNotes(data).path('box-s1');
  expect(existsSync(path)).toBe(false);
  writeFileSync(path, 'Two open.');
  expect(path).toBe(join(data, 'notes', 'box-s1.md'));
  expect(statSync(join(data, 'notes')).mode & 0o777).toBe(0o700);
  // Another fluxd in the same folder leaves them as they are.
  expect(readFileSync(openNotes(data).path('box-s1'), 'utf8')).toBe('Two open.');
});

test('only the notes of the session that is erased go', async () => {
  const { path, forget } = openNotes(await tempFolder());
  writeFileSync(path('one'), 'x');
  writeFileSync(path('two'), 'x');
  await forget('one');
  await forget('never-had-any');
  expect([existsSync(path('one')), existsSync(path('two'))]).toEqual([false, true]);
  mkdirSync(path('one'));
  await forget('one');
  expect(existsSync(path('one'))).toBe(false);
});

test('without the folder fluxd starts all the same', async () => {
  const data = await tempFolder();
  writeFileSync(join(data, 'notes'), 'in the way');
  expect(openNotes(data).path('one')).toBe(join(data, 'notes', 'one.md'));
});
