import { expect, test } from 'vitest';

import { atTerminal } from '../../test/at-terminal.ts';
import { added, person, removed } from '../../test/people.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { openBox } from '../open-box.ts';
import { removeCommand } from './remove-command.ts';
import { terminalServer } from './terminal-server.ts';

test('no number of members and no length of their names keeps a thief in', async () => {
  let time = new Date(2026, 11, 24).getTime();
  const folder = await tempFolder();
  const [old, lost] = await Promise.all([person(), person()]);
  const box = await openBox(folder, () => time);
  await box.members.add({ key: old.key, type: 'full' });
  await box.members.add({ key: lost.key, type: 'full' });
  const close = await terminalServer({
    folder,
    run: (_, terminal) =>
      removeCommand(terminal, lost.id, {
        self: box.id,
        members: box.members,
        tell: () => {},
        now: () => time,
      }),
    fault: () => {},
  });
  const thieves = await Promise.all(Array.from({ length: 1000 }, () => person()));
  const name = '\u{1F642}'.repeat(100);
  time += 86_400_000;
  // Each also says that the old box was removed, so that its own lines grow too.
  await box.members.take([
    { from: lost.id, texts: thieves.map((one) => added(one, lost, { name })) },
    ...thieves.map((one) => ({ from: one.id, texts: [removed(old)] })),
  ]);
  const at = atTerminal(folder, 'members', 'remove', lost.id);
  await at.answer('if it is not: ', '2026-12-25');
  await at.answer('if it is right: ', '');
  await at.answer('(yes/no) ', 'yes');
  expect(await at.code).toBe(0);
  expect(box.members.standing(old.id)).toBe('served');
  expect(thieves.filter(({ id }) => box.members.standing(id) !== 'removed')).toEqual([]);
  close();
  box.close();
});
