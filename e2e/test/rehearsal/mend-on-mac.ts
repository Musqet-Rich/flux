import assert from 'node:assert/strict';

import { pidOf, until } from '../service-here.ts';
import { atWork } from './at-work.ts';
import { candidates } from './candidates.ts';
import { type PersonOnMac, runsSecond } from './person-on-mac.ts';

// The line in the notes of a release where a service runs already, and taking it all away.

const { second } = candidates;

// Damaged on the disk, while the service runs.
export const mend = async (person: PersonOnMac): Promise<void> => {
  const { type, damage, installed, page } = person;
  const before = await pidOf(installed);
  damage(second);
  await type(candidates.lineFor(person.world, second, '--keep-box'));
  await pidOf(installed, before);
  await runsSecond(person);
  await atWork.says(page, 'after it was mended');
};

// It asks first while a turn goes on, and an answer is there a moment before its turn has ended.
const remove = async ({ type, left, installed }: PersonOnMac): Promise<string> => {
  await until('no turn goes on', () => {
    const { status, said } = installed.fluxd('at-work');
    return status === 0 && said === '' ? true : null;
  });
  const said = await type('fluxd remove');
  assert.deepEqual(left(), ['the data']);
  return said;
};

export const removeAndInstall = async (person: PersonOnMac): Promise<void> => {
  const { type, installed, page } = person;
  assert.match(await remove(person), /^fluxd is removed\.\nThe box is still in /u);
  await type(candidates.lineFor(person.world, second, '--keep-box'));
  await pidOf(installed);
  await atWork.says(page, 'after a new installation');
  await remove(person);
};
