import type { ReactElement } from 'react';

import type { ChatItem, FluxWhat } from '../chat/chat-item.ts';
import type { Names } from '../chat/name-text.ts';
import { wakeText } from '../chat/wake-text.ts';
import { BroughtReports } from './BroughtReports.tsx';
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
  work: 'Flux: about its work',
};

const nameOf = (item: Item, names: Names): string =>
  item.kind === 'wake' ? wakeText.wake(item.brings, item.isAtRest, names) : told[item.what];

// Whether the reports do not say it all, so that the message itself has to.
const hasMore = (item: Item): boolean => {
  if (item.kind === 'flux' || item.isAtRest) return true;
  const { reports, lacking, orders } = item.brings;
  return reports.length === 0 || lacking + orders > 0;
};

// What Flux told the agent, as one short row that opens.
export const FluxRow = ({ item, names, read, parts, goal }: Props): ReactElement => (
  <FoldedRow name={nameOf(item, names)} goal={goal}>
    {item.kind === 'wake' ? <BroughtReports brings={item.brings} {...{ names, parts }} /> : null}
    {hasMore(item) ? <LongText words={item.words} read={read} /> : null}
  </FoldedRow>
);
