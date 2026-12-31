import { setApart } from './set-apart.ts';
import { timeAgo } from '../time-ago.ts';
import type { FailedOrder, Named, RestingMember, StuckLead, WaitingReport } from './wake-facts.ts';
import type { Fits } from './what-fits.ts';

const whom = { none: 'nobody', manager: 'its manager', operator: 'the operator' };

const reasons = new Map([
  ['expired', 'not done in time'],
  ['cancelled', 'withdrawn'],
  ['not_allowed', 'refused, as you may not order that'],
  ['not_possible', 'refused, as it cannot be done as things are'],
  ['unsupported', 'refused, as its box does not know such an order yet'],
  ['no_manager', 'refused, as nobody can report to you now'],
  ['not_a_lead', 'refused, as you lead nobody'],
  ['team_full', 'refused, as as many are open under you as may be'],
  [
    'opened_enough',
    'refused, as the sessions of its box opened as many within 24 hours as they may',
  ],
  ['wrong_agent', 'refused, as that kind of agent may not hold the role'],
  ['interrupted', 'cut off, so nobody can say how far it came'],
]);

// An id that its box could have made up as words. Ours are never like that.
const isPlain = /^[\da-f-]{1,36}$/u;
const idOf = (id: string, { limited }: Named): string =>
  limited === undefined || isPlain.test(id) ? ` ${id}` : '';

// Of the session. The first part of its id is that of its box.
const nameOf = (one: Named): string => {
  const isOurs = one.limited === undefined || isPlain.test(one.id.slice(23));
  return isOurs ? `${one.name}, id ${one.id}` : one.name;
};

const orderLine = ({ id, about, code, at }: FailedOrder, now: number): string =>
  `- ${about}, ${timeAgo(at, now)}: ${reasons.get(code ?? '') ?? 'it failed'}. Order ${id}.`;

const said = ({ body: { status, next }, from }: WaitingReport): string[] => {
  if (from.limited !== undefined) return [`Text not shown, it comes from ${from.limited}.`];
  return [
    setApart(status),
    ...(typeof next === 'string' && next !== '' ? ['Next:', setApart(next)] : []),
  ];
};

const reportText = (report: WaitingReport, now: number): string => {
  const { body, from, at } = report;
  const byFlux = typeof body.code === 'string' ? ', written by Flux in its place' : '';
  return [
    `Report${idOf(body.id, from)}${byFlux}, ${timeAgo(at, now)}, from the ${nameOf(from)}: ${body.kind}, needs ${whom[body.needs]}.`,
    ...said(report),
    ...(report.saysStopped() ? ['Stopped by the operator: leave it unless they ask.'] : []),
    ...(report.saysWrote() ? ['The operator wrote to it.'] : []),
  ].join('\n');
};

const restLine = ({ of, asks }: RestingMember): string => {
  const id = asks === undefined ? '' : idOf(asks, of);
  return `- ${nameOf(of)}${id === '' ? '' : `, report${id}`}`;
};

const restLines = (resting: readonly RestingMember[]): string[] => {
  const asked = resting.filter(({ asks }) => asks !== undefined);
  const others = resting.filter(({ asks }) => asks === undefined);
  return [
    ...(asked.length > 0
      ? [['Still waiting for your answer:', ...asked.map((one) => restLine(one))].join('\n')]
      : []),
    ...(others.length > 0
      ? [['At rest, nothing asked:', ...others.map((one) => restLine(one))].join('\n')]
      : []),
  ];
};

const stuckLine = ({ of, how, waiting }: StuckLead, now: number): string => {
  const [first] = waiting;
  const count = waiting.length === 1 ? '1 report waits' : `${String(waiting.length)} reports wait`;
  const oldest =
    first === undefined
      ? ''
      : `, the oldest ${timeAgo(first.at, now)}, from the ${nameOf(first.from)}`;
  return `- ${nameOf(of)}: ${how}. ${count} for it${oldest}.`;
};

const stuckLines = (stuck: readonly StuckLead[], now: number): string[] => {
  const those = stuck.filter(({ wakes }) => wakes);
  const stopped = stuck.filter(({ wakes }) => !wakes);
  return [
    ...(those.length > 0
      ? [
          [
            'These Leads get nothing of what waits for them. See what you can do, or answer in their place:',
            ...those.map((one) => stuckLine(one, now)),
          ].join('\n'),
        ]
      : []),
    ...(stopped.length > 0
      ? [
          [
            'Only for you to know, as the operator stopped them. Leave them unless they ask:',
            ...stopped.map((one) => stuckLine(one, now)),
          ].join('\n'),
        ]
      : []),
  ];
};

const counted = (count: number, one: string, many: string): string =>
  count === 1 ? `1 more ${one}` : `${String(count)} more ${many}`;

const moreLines = ({ orders, reports }: Fits<unknown, unknown>['more']): string[] => {
  const left = [
    ...(orders > 0
      ? [counted(orders, 'order that came to nothing', 'orders that came to nothing')]
      : []),
    ...(reports > 0 ? [counted(reports, 'report', 'reports')] : []),
  ];
  if (left.length === 0) return [];
  return [`Not in this message, and still to come: ${left.join(' and ')}.`];
};

// What stands in front of the reports, always whole.
interface Beside {
  readonly stuck: readonly StuckLead[];
  readonly resting: readonly RestingMember[];
  readonly now: number;
}

// All that a wake says, but for the line in front that names Flux.
const all = (
  { orders, reports, more }: Fits<WaitingReport, FailedOrder>,
  { stuck, resting, now }: Beside,
): string =>
  [
    ...stuckLines(stuck, now),
    ...restLines(resting),
    ...(orders.length > 0
      ? [['These orders of yours came to nothing:', ...orders.map(({ text }) => text)].join('\n')]
      : []),
    ...reports.map(({ text }) => text),
    ...moreLines(more),
  ].join('\n\n');

// The words of a wake (6-director, 3.3).
export const wakeWords = { orderLine, reportText, all };
