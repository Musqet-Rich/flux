import type { CheckApp } from '../../../../packages/pretend-fluxd/src/checks/check-app.ts';
import { inTurn } from './in-turn.ts';

// Each of the 13 has work five times, as fast as it goes. In seconds.
export const allAtWork = async (app: CheckApp, open: readonly string[]): Promise<number> => {
  const from = performance.now();
  await inTurn([1, 2, 3, 4, 5], async () => {
    const before = open.map((one) => ({ one, count: app.bodies('turn.ended', one).length }));
    await inTurn(open, (one) => app.say(one, 'Look again.'));
    await inTurn(before, ({ one, count }) => app.rest(one, count + 1));
  });
  return (performance.now() - from) / 1000;
};
