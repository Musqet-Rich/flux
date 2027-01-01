import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import type { Page } from '../page.ts';
import { pidOf } from '../service-here.ts';
import { atWork } from './at-work.ts';
import { candidates } from './candidates.ts';
import { mustRun } from './must-run.ts';
import { type NewMac, newMac } from './new-mac.ts';
import { publish } from './publish.ts';
import type { World } from './releasing.ts';

const { first, second } = candidates;

// Somebody at a Mac with fluxd as a service, with a browser beside it.
export interface PersonOnMac extends NewMac {
  readonly t: TestContext;
  readonly world: World;
  readonly page: Page;
}

// Installs the first version by the line in its notes, lets in a browser and begins a session.
export const arriveOnMac = async (t: TestContext, world: World): Promise<PersonOnMac> => {
  await publish(t, world, first);
  const mac = newMac(t, world);
  assert.deepEqual(mac.left(), []);
  assert.match(
    await mac.type(candidates.lineFor(world, first)),
    /fluxd 3\.0\.0-rc\.901 is installed and runs as a service\./u,
  );
  await pidOf(mac.installed);
  const person = { ...mac, t, world, page: await mac.letIn() };
  await atWork.begin(person.page);
  return person;
};

// It is in force, and it is the one that runs.
export const runsSecond = async ({ type, installed }: PersonOnMac): Promise<void> => {
  assert.match(await type('fluxd --version'), /^fluxd 3\.0\.0-rc\.902, commit /u);
  mustRun(await installed.output(), second);
};
