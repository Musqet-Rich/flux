import type { Brings } from './chat-item.ts';
import { countOf } from './count-of.ts';
import type { Names } from './name-text.ts';
import { needsSomebody } from './needs-somebody.ts';

const mostNamed = 2;

const needText = ({ reports, lacking }: Brings): string | undefined => {
  const count = reports.filter(({ report }) => needsSomebody(report)).length;
  if (count === 0) return undefined;
  const atLeast = lacking === 0 ? '' : 'at least ';
  return `${atLeast}${String(count)} ${count === 1 ? 'needs' : 'need'} somebody`;
};

const whomText = ({ reports }: Brings, names: Names): string | undefined => {
  const sessions = [...new Set(reports.map(({ session }) => session))];
  if (sessions.length === 0) return undefined;
  const titles = sessions
    .flatMap((one) => names(one).title ?? [])
    .slice(0, mostNamed)
    .map((title) => `“${title}”`);
  const others = sessions.length - titles.length;
  if (titles.length === 0) {
    return `From ${others === 1 ? 'another session' : `${String(others)} other sessions`}`;
  }
  if (others === 0) return `From ${titles.join(' and ')}`;
  return `From ${titles.join(', ')} and ${String(others)} ${others === 1 ? 'other' : 'others'}`;
};

// How many Leads get nothing, how many reports a message brings, how many need somebody, and from whom, in this order, as the end of
// it may not fit.
const brought = (brings: Brings, names: Names): string => {
  const { reports, lacking, orders, stuck } = brings;
  const count = reports.length + lacking;
  const what = [
    stuck === 0 ? undefined : `${countOf(stuck, 'Lead')} ${stuck === 1 ? 'gets' : 'get'} nothing`,
    count === 0 ? undefined : countOf(count, 'report'),
    needText(brings),
    orders === 0 ? undefined : `${countOf(orders, 'order')} came to nothing`,
  ].filter((part) => part !== undefined);
  return [what.join(', '), whomText(brings, names)].filter((part) => part !== undefined).join('. ');
};

const wake = (brings: Brings, isAtRest: boolean, names: Names): string => {
  if (!isAtRest) return `Flux: ${brought(brings, names)}`;
  const count = brings.reports.length;
  const more = count === 0 ? '' : `. ${countOf(count, 'report')} came with it`;
  return `Flux: some of its team are at rest, nothing new asked${more}`;
};

export const wakeText = { brought, wake };
