import type { Requests } from '@flux/protocol';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

const amount = (sum: number): string =>
  sum > 0 && sum < 0.01 ? 'Less than $0.01' : dollars.format(sum);

// What a session has cost, in words. A price that nobody knows is said and never shown as nothing.
// Missing if nothing was used yet. What a cut turn used nobody knows, so then it is the least, and of
// a least of nothing there is nothing to say.
export const costText = ({
  dollars: sum,
  unpriced,
  partial,
}: Requests['session.cost']['result']): string | undefined => {
  const isPart = partial === true;
  if (sum === null || (isPart && sum < 0.005)) {
    if (unpriced.length > 0) return 'Price unknown';
    return isPart ? 'Not known' : undefined;
  }
  const known = `${isPart ? `At least ${dollars.format(sum)}` : amount(sum)} at API prices`;
  return unpriced.length === 0
    ? known
    : `${known}, and more for ${unpriced.join(', ')}: price unknown`;
};
