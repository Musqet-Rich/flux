import assert from 'node:assert/strict';

import { program } from '../program.ts';
import { pidOf, until } from '../service-here.ts';
import { atWork } from './at-work.ts';
import { candidates } from './candidates.ts';
import { type PersonOnMac, runsSecond } from './person-on-mac.ts';
import { mustTellOfCut } from './person.ts';
import { publish } from './publish.ts';
import { readOnMac } from './read-on-mac.ts';

// Updates of a service, which fluxd and launchd put into effect without the person.

const { second, dying } = candidates;

export const updateInTurn = async (person: PersonOnMac): Promise<void> => {
  const { t, world, open, type, installed, page } = person;
  const before = await pidOf(installed);
  await publish(t, world, second);
  await atWork.longTurn(page);
  const update = open('fluxd update');
  await update.until('Waiting for one session at work');
  assert.equal(await pidOf(installed), before);
  await type('fluxd update --now');
  const { status, said } = await program.result(update);
  t.diagnostic(said);
  assert.equal(status, 0, said);
  await pidOf(installed, before);
  await runsSecond(person);
  await atWork.says(page, 'after the update');
  mustTellOfCut(readOnMac());
};

export const wayBack = async (person: PersonOnMac): Promise<void> => {
  const { t, world, type, installed, page } = person;
  await publish(t, world, dying.version, dying.changes);
  await type('fluxd update --now');
  await until('launchd has started it more than once', async () =>
    (await installed.output()).split('TypeError: a broken one').length > 2 ? true : null,
  );
  assert.match(await type('fluxd update --back'), /The service goes on with it/u);
  await pidOf(installed);
  await runsSecond(person);
  await atWork.says(page, 'after the way back');
};
