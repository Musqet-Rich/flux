import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Program } from './test/program.ts';
import { atWork } from './test/rehearsal/at-work.ts';
import { candidates } from './test/rehearsal/candidates.ts';
import { mend, removeAndInstall } from './test/rehearsal/mend-and-remove.ts';
import { newComputer } from './test/rehearsal/new-computer.ts';
import { end, isAt, mustTellOfCut, type Person, succeeds } from './test/rehearsal/person.ts';
import { publish } from './test/rehearsal/publish.ts';
import { workInRepo } from './test/rehearsal/work-in-repo.ts';

// What a person does with the first candidates, on a computer that is a container: the line in the notes of a release,
// pairing over HTTPS, work, an update in the middle of a turn, updates that are no good, a damaged one,
// the way back, and taking it away.

const { first, second, spoilt, dying } = candidates;

const updateInTurn = async (person: Person, running: Program): Promise<Program> => {
  const { t, world, computer, page } = person;
  await publish(t, world, second);
  computer.sync();
  await atWork.longTurn(page);
  // Nobody would start it again here, so it waits for no turn and says what to do.
  assert.match(
    await succeeds(person, 'fluxd update'),
    /rc\.902 is in force from the next start\.[^]*stop it and start it again/u,
  );
  await isAt(person, second);
  await end(running);
  const next = await computer.fluxd();
  await atWork.says(page, 'after the update');
  mustTellOfCut(computer.read());
  return next;
};

const refusals = async (person: Person): Promise<void> => {
  const { t, world, computer, page } = person;
  await publish(t, world, spoilt.version, spoilt.changes);
  const [good, bad] = [computer.assets(second), computer.assets(spoilt.version)];
  // The last one is loaded and good, so what follows it would find it there and load nothing.
  const faults = [
    ['a file is another one', `echo >> ${bad}/fluxd.mjs`, 'are not the ones that were signed'],
    ['another signature', `cp ${good}/manifest.json.sig ${bad}/`, 'is not signed as a release'],
    ['an earlier one with its number', `cp ${good}/* ${bad}/`, 'is not signed as a release'],
    ['it does not start here', `touch ${spoilt.marker}`, 'does not start on this box'],
  ] as const;
  for (const [name, line, why] of faults) {
    computer.sync();
    computer.meddle(line);
    // oxlint-disable-next-line no-await-in-loop -- one after the other
    const { status, said } = await computer.type('fluxd update');
    t.diagnostic(`${name}:\n${said}`);
    assert.equal(status, 1);
    assert.ok(said.includes('it was not updated, and goes on as it is') && said.includes(why));
  }
  // The next version is made on top of this one, so it looks for the file too.
  computer.meddle(`rm ${spoilt.marker}`);
  await isAt(person, second);
  await atWork.says(page, 'after the refusals');
};

const wayBack = async (person: Person, running: Program): Promise<Program> => {
  const { t, world, computer, page } = person;
  await publish(t, world, dying.version, dying.changes);
  computer.sync();
  await atWork.update(page, (await succeeds(person, 'hostname')).trim(), dying.version);
  await end(running);
  const broken = computer.open('fluxd');
  await broken.until('a broken one');
  await broken.ended;
  assert.match(await succeeds(person, 'fluxd update --back'), /rc\.902 is in force again/u);
  const next = await computer.fluxd();
  await isAt(person, second);
  await atWork.says(page, 'after the way back');
  return next;
};

await test('from the line in the notes until it is removed', { timeout: 900_000 }, async (t) => {
  const { world, computer, letIn } = await newComputer(t, first);
  t.diagnostic('the line in the notes, and a browser that is let in');
  const installed = await computer.type(candidates.lineFor(world, first));
  t.diagnostic(`${candidates.lineFor(world, first)}\n${installed.said}`);
  assert.match(installed.said, /fluxd 3\.0\.0-rc\.901 is installed\./u);
  const running = await computer.fluxd();
  const person = { t, world, computer, page: await letIn() };
  await isAt(person, first);
  await atWork.day(person.page, world.folder);
  await workInRepo(computer, person.page);

  t.diagnostic('an update in the middle of a turn');
  const updated = await updateInTurn(person, running);

  t.diagnostic('versions that are no good are refused, and the old one goes on');
  await refusals(person);

  t.diagnostic('the one in force is damaged, and the line in the notes mends it');
  const mended = await mend(person, updated);

  t.diagnostic('one that ends at once is in force, and the way back');
  const back = await wayBack(person, mended);

  t.diagnostic('it is removed, and a new installation goes on with the box');
  await removeAndInstall(person, back);
});
