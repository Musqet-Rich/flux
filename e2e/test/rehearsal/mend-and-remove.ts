import assert from 'node:assert/strict';

import type { Program } from '../program.ts';
import { atWork } from './at-work.ts';
import { candidates } from './candidates.ts';
import { end, isAt, type Person, succeeds } from './person.ts';

// The line in the notes of a release where there is something already, and taking it all away.

const { second } = candidates;
const versions = '/home/node/.local/share/fluxd/versions';

// The program in force is damaged, so it does not even say its version.
export const mend = async (person: Person, running: Program): Promise<Program> => {
  const { t, computer, page } = person;
  await end(running);
  computer.meddle(`for file in ${versions}/*${second}*/fluxd.mjs; do echo '}' > "$file"; done`);
  const broken = await computer.type('fluxd');
  assert.notEqual(broken.status, 0);
  t.diagnostic(`fluxd\n${broken.said}`);
  await succeeds(person, candidates.lineFor(person.world, second, '--keep-box'));
  await isAt(person, second);
  const next = await computer.fluxd();
  await atWork.says(page, 'after it was mended');
  return next;
};

const isProgram = (file: string): boolean => file.startsWith('./.local/');

export const removeAndInstall = async (person: Person, running: Program): Promise<void> => {
  const { t, computer, page } = person;
  // It runs in another window.
  const refused = await computer.type('fluxd remove');
  t.diagnostic(`fluxd remove\n${refused.said}`);
  assert.equal(refused.status, 1);
  await isAt(person, second);
  await atWork.says(page, 'after the refused removal');

  await end(running);
  const before = computer.files();
  assert.ok(before.some((file) => isProgram(file)));
  assert.ok(before.some((file) => file.includes('/readme.md ')));
  const said = await succeeds(person, 'fluxd remove');
  assert.match(said, /^fluxd is removed\.\nThe box is still in /u);
  assert.deepEqual(
    computer.files(),
    before.filter((file) => !isProgram(file)),
  );
  assert.notEqual((await computer.type('command -v fluxd')).status, 0);

  // The line that it says goes on with the box, as it is on the screen.
  const [, line = ''] = /^ {2}(curl .*)$/mu.exec(said) ?? [];
  await succeeds(person, line);
  await isAt(person, second);
  await computer.fluxd();
  await atWork.says(page, 'after a new installation');
};
