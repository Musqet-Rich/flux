// The pretend fluxd as the shared checks want it. Not a test itself.
import type { Bench, PretendOptions, SharedCheck } from '../src/index.ts';
import { clocks, pretendFluxd } from '../src/index.ts';
import { network } from '../src/network.ts';

const changed = (): string => '/code/lantern';

// Runs a check against a pretend fluxd of its own, which stands still once it is over. `through`
// may put something between the two.
export const onPretend = async (
  { run }: SharedCheck,
  options: PretendOptions = {},
  through: (bench: Bench) => Bench = (bench) => bench,
): Promise<void> => {
  let isOver = false;
  const clock = {
    now: clocks.real.now,
    after: (milliseconds: number, then: () => void) =>
      clocks.real.after(milliseconds, () => {
        if (!isOver) then();
      }),
  };
  const { open, sleep, wake } = pretendFluxd({ pace: 1, clock, ...options });
  const { harbour: box, attic } = network;
  const sleeper = {
    box: attic,
    sleep: () => {
      sleep(attic);
    },
    wake: () => {
      wake(attic);
    },
  };
  try {
    const agent = { agent: 'claude', long: 'Take a long while', give: 'Give me the totals' };
    await run(through({ open, box, ...agent, changed, sleeper }));
  } finally {
    isOver = true;
  }
};
