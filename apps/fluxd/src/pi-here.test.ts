import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { deletedSession } from '../test/deleted-session.ts';
import { smallPi } from '../test/small-pi.ts';
import { filesIn, tempFolder } from '../test/temp-folder.ts';
import { agentsHere } from './agents-here.ts';

const here = (folder: string, env: Record<string, string>): ReturnType<typeof agentsHere> =>
  agentsHere({ folder, env, warn: () => {} });

test('the Pi on the PATH is an agent too, with what the person has set up in it', async () => {
  const [folder, bin] = [await tempFolder(), await tempFolder()];
  await smallPi(bin);
  const PATH = [bin, process.env['PATH']].join(':');
  const given = await here(folder, { PATH, HOME: folder });
  const pi = given.agents.get('pi');
  expect(pi?.ownModel).toBe('default');
  expect(await pi?.agent.signIn({ ...given.signIn(), folder })).toEqual({
    pays: 'unknown',
    isItsOwn: true,
    others: [],
  });
});

test('what Pi has kept can be erased also when it is not installed, with what Flux wrote beside it', async () => {
  const folder = await tempFolder();
  const [id, other] = [deletedSession.uuid(1), deletedSession.uuid(2)];
  for (const one of [id, other]) {
    mkdirSync(join(folder, 'pi', one, 'history'), { recursive: true });
    writeFileSync(join(folder, 'pi', one, 'given.jsonl'), '');
    writeFileSync(join(folder, 'pi', one, 'history', 'a.jsonl'), '{}');
  }
  const given = await here(folder, { PATH: '/nowhere', HOME: folder });
  await given.eraseHistory(id, () => false);
  expect((await filesIn(join(folder, 'pi'))).toSorted()).toEqual([id, other]);
  await given.eraseHistory(id, () => true);
  expect(await filesIn(join(folder, 'pi'))).toEqual([other]);
  // There is nothing left of it, and that is fine.
  await expect(given.eraseHistory(id, () => true)).resolves.toBeUndefined();
});

test('what cannot be deleted is not said to be', async () => {
  const folder = await tempFolder();
  const id = deletedSession.uuid(1);
  const inside = join(folder, 'pi', id);
  mkdirSync(inside, { recursive: true });
  writeFileSync(join(inside, 'given.jsonl'), '');
  await chmod(inside, 0o500);
  const given = await here(folder, { PATH: '/nowhere', HOME: folder });
  await expect(given.eraseHistory(id, () => true)).rejects.toThrow(id);
  await chmod(inside, 0o700);
});

test('erasing follows no link out of the folder of fluxd', async () => {
  const [folder, elsewhere] = [await tempFolder(), await tempFolder()];
  const [id, linked] = [deletedSession.uuid(1), deletedSession.uuid(2)];
  writeFileSync(join(elsewhere, 'of-the-person.jsonl'), '{}');
  mkdirSync(join(folder, 'pi', id), { recursive: true });
  symlinkSync(elsewhere, join(folder, 'pi', id, 'history'));
  symlinkSync(elsewhere, join(folder, 'pi', linked));
  const given = await here(folder, { PATH: '/nowhere', HOME: folder });
  await given.eraseHistory(id, () => true);
  await given.eraseHistory(linked, () => true);
  expect(await filesIn(join(folder, 'pi'))).toEqual([]);
  expect(await filesIn(elsewhere)).toEqual(['of-the-person.jsonl']);
});
