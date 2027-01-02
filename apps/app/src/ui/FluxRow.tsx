import type { Report } from '@flux/protocol';
import type { ReactElement } from 'react';

import type { ChatItem, FluxWhat } from '../chat/chat-item.ts';
import type { Names } from '../chat/name-text.ts';
import { wakeText } from '../chat/wake-text.ts';
import { BroughtReports } from './BroughtReports.tsx';
import { useWholeText } from '../hooks/useWholeText.ts';
import type { ChatItemProps } from './chat-item-props.ts';
import { FoldedRow } from './FoldedRow.tsx';
import { LongText } from './LongText.tsx';

type Item = Extract<ChatItem, { kind: 'wake' | 'flux' }>;

interface Props extends Omit<ChatItemProps, 'session'> {
  item: Item;
}

const told: Readonly<Record<FluxWhat, string>> = {
  carry_on: 'Flux: carry on with the work',
  worktree: 'Flux: about its worktree',
  pull_request: 'Flux: what became of a pull request',
  update: 'Flux: an update is coming',
  work: 'Flux: about its work',
};

const nameOf = (item: Item, names: Names): string =>
  item.kind === 'wake' ? wakeText.wake(item.brings, item.isAtRest, names) : told[item.what];

// Whether this wake may be about members at rest: with one of these there is no knowing, as whether it
// wakes a manager goes by who stopped that session.
const mayRest = ({ kind, needs }: Report): boolean =>
  needs === 'none' && (kind === 'progress' || kind === 'stopped');

// Whether the reports do not say it all, so that the message itself has to.
const hasMore = (item: Item): boolean => {
  if (item.kind === 'flux' || item.isAtRest) return true;
  const { reports, lacking, orders, stuck } = item.brings;
  return lacking + orders + stuck > 0 || reports.every(({ report }) => mayRest(report));
};

// What Flux told the agent, as one short row that opens.
export const FluxRow = ({ item, names, read, parts, goal }: Props): ReactElement => {
  const whole = useWholeText(item.words, read);
  return (
    <FoldedRow name={nameOf(item, names)} goal={goal}>
      {item.kind === 'wake' ? <BroughtReports brings={item.brings} {...{ names, parts }} /> : null}
      {hasMore(item) ? <LongText whole={whole} /> : null}
    </FoldedRow>
  );
};
