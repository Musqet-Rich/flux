import type { Step } from '../src/agent/script.ts';
import type { Random } from '../src/log/test/random.ts';

const done = (status: string): Step => ({
  do: 'call',
  tool: 'flux_report',
  input: { kind: 'progress', needs: 'none', status },
});

const wait = (pr: string): Step[] => [
  { do: 'call', tool: 'flux_pr', input: { pr } },
  done('At it.'),
];

// What an agent does about a pull request: opens one and waits for it, or waits again for one of which it is
// told that something is still to be done.
export const trialRequests = (dice: Random): ((given: string) => Step[]) => {
  let opened = 0;
  return (given) => {
    const again =
      /wait again/u.test(given) && /github\.com\/(\S+#\d+) that you waited for/u.exec(given)?.[1];
    if (typeof again === 'string' && dice.below(3) > 0) return wait(again);
    if (dice.below(10) > 0) return [];
    opened += 1;
    const address = `https://github.com/team/web/pull/${String(opened)}`;
    return [{ do: 'publish', address }, ...wait(address)];
  };
};
