import type { Requests } from '@flux/protocol';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

const amount = (sum: number): string =>
  sum > 0 && sum < 0.01 ? 'Less than $0.01' : dollars.format(sum);

// What a session has cost, in words. A price that nobody knows is said and never shown as nothing.
// Missing if nothing was used yet.
export const costText = ({
  dollars: sum,
  unpriced,
}: Requests['session.cost']['result']): string | undefined => {
  if (sum === null) return unpriced.length === 0 ? undefined : 'Price unknown';
  const known = `${amount(sum)} at API prices`;
  return unpriced.length === 0
    ? known
    : `${known}, and more for ${unpriced.join(', ')}: price unknown`;
};
