// @full-writes
import { expect, test } from 'vitest';

import type { RunningBox } from '../../test/start-box.ts';
import { teamIn } from '../../test/team-world.ts';
import { updatesAfterDeath } from '../../test/updates-after-death.ts';
import { updatingLead } from '../../test/updating-lead.ts';

const { web } = updatingLead;
const { isOf, come } = updatesAfterDeath;
const told =
  'In that turn you had asked for these changes to your team: rename to "Done" and close:';

const standing = ({ store }: RunningBox): object => {
  const { title, place } = teamIn(store).row(web);
  return { title, place: place?.place };
};
const isMark = isOf('session.mark', '"place"');

test('fluxd dies before it is on the disk: nothing is done, and nothing is told', async () => {
  const { box, carryOn } = await come(isOf('command', 'session.update'), 'before');
  expect(standing(box)).toEqual({ title: 'web', place: undefined });
  expect(carryOn).toContain('carry on');
  expect(carryOn).not.toContain('changes to your team');
});

test.each([
  ['once it is on the disk', isOf('command', 'session.update'), 'after'],
  ['just before it is closed', isMark, 'before'],
  ['once it is closed', isMark, 'after'],
  ['before the result', isOf('command.result', '"worktree"'), 'before'],
  ['once all is done', isOf('command.result', '"worktree"'), 'after'],
] as const)(
  'fluxd dies %s: it is done once and whole, and the Lead is told',
  async (_, isIt, when) => {
    const { box, carryOn } = await come(isIt, when);
    expect(standing(box)).toEqual({ title: 'Done', place: 'settled' });
    expect(box.bodies('session.mark', web)).toHaveLength(2);
    expect(carryOn).toContain(`${told} "Done" id ${web} (done). Look with flux_read`);
  },
);
