import { expect, test } from 'vitest';

import { checkApp } from '../check-app.ts';
import { wholeBox } from '../whole-box.ts';
import { actsOf } from './acts-of.ts';
import { allAtWork } from './all-at-work.ts';
import { inTurn } from './in-turn.ts';
import { madeMonth } from './made-month.ts';
import { measuredBox } from './measured-box.ts';
import { measuring } from './measuring.ts';

// What fluxd costs with the log of a busy month (docs/engineering.md). By hand only, and with nothing else on the
// computer: `COST="<days> <times a day> <tens of closed sessions> <quiet minutes>" pnpm exec vitest run --config
// apps/fluxd/test/cost/vitest.config.ts`.
const [days = 2, times = 5, closed = 2, quiet = 0.1] = (process.env['COST'] ?? '')
  .split(' ')
  .filter(Boolean)
  .map(Number);

const { say, round, sizeOf } = measuring;

test('what a busy month costs', async () => {
  const whole = await wholeBox();
  const from = performance.now();
  const month = await madeMonth(whole, { days, times, closed });
  const { entries, span, open } = month;
  // Else fluxd would take all of it for news.
  expect(span).toBeGreaterThan(days - 1);
  say([
    `${String(entries)} entries of ${span.toFixed(1)} days, ${String(13 + 10 * closed)} sessions, 13 of them open; made in ${round((performance.now() - from) / 1000)} s; the folder has ${sizeOf(whole.folder)}`,
  ]);
  // The words go into the index of the search once, which a box that ran all month has done long ago.
  const first = await measuredBox(whole);
  await measuring.untilIdle(first);
  await first.close();
  const box = await measuredBox(whole);
  await measuring.start(box);
  await measuring.quiet(box, quiet);
  const app = await checkApp(whole);
  await inTurn(actsOf(app, month), ([name, ...acts]) => measuring.act(box, name, ...acts));
  await inTurn([1, 2], async () => {
    await box.how();
    say([`5 turns for each of the 13, in ${round(await allAtWork(app, open))} s`]);
    measuring.facts('after them', await box.how(), box);
  });
  await measuring.quiet(box, quiet);
  await box.close();
  say([`the folder has ${sizeOf(whole.folder)}`]);
});
