import { expect, onTestFinished, test } from 'vitest';

import { countedLog } from '../../test/counted-log.ts';
import { deskIn } from '../../test/desk-in.ts';
import { teamThatRings } from '../../test/team-that-rings.ts';
import { tempFolder } from '../../test/temp-folder.ts';

// The look once a minute at what no entry of a session tells of.

const minute = 60_000;

test('it looks closer only at those of a team that need somebody', async () => {
  let time = 1_800_000_000_000;
  const { around: aroundStore, calls } = countedLog();
  const at = await deskIn(await tempFolder(), {
    post: () => Promise.resolve({ came: 'sent' }),
    now: () => time,
    aroundStore,
  });
  onTestFinished(at.close);
  const { begin, state, desk } = at;
  const lead = begin('lead', { reportsTo: 'director' });
  const [asks, ...others] = ['a', 'b', 'c'].map((title) => begin(title, { reportsTo: lead }));
  const alone = begin('in no team');
  for (const one of others) state(one, {});
  for (const one of [asks, alone]) state(String(one), { run: 'needs_you', why: 'question' });
  desk.see();
  time += minute;
  desk.work();
  calls();
  time += minute;
  desk.work();
  const about = calls().join(' ');
  expect([lead, ...others, alone].filter((one) => about.includes(one))).toEqual([lead]);
  expect(about).toContain(String(asks));
});

test('a clock that is put back holds it up no longer than any other minute', async () => {
  const world = await teamThatRings();
  const boss = world.open('director');
  world.direct(boss);
  const lead = world.open('lead', 'director');
  world.state(lead, { run: 'needs_you', why: 'question' });
  await world.round();
  world.pass(-10 * minute);
  // Only this look finds that nobody is above it now, as nothing is written of the Lead itself.
  world.erase(boss);
  const { desk } = world.at();
  desk.work();
  world.pass(minute / 2);
  desk.work();
  await desk.idle();
  expect(world.shown()).toEqual(['lead: It asks you something.']);
});
