import { copier } from './log/copier.ts';
import type { LogStore } from './log/log-store.ts';
import { watchDamage } from './log/watch-damage.ts';
import type { Members } from './members/members.ts';

export interface MendOptions {
  // This box.
  self: string;
  store: LogStore;
  members: Members;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

// Boxes do not connect to each other yet.
const nobody = { ask: (): void => {}, tell: (): void => {} };

// Asks the other boxes for what the disk has damaged. With no other box in the network it is given
// up, and is a hole from then on. Gives what ends it.
export const mendFromOthers = ({ self, store, members, warn }: MendOptions): (() => void) => {
  const others = (): string[] =>
    members
      .all()
      .filter(({ id, standing }) => id !== self && standing !== 'removed')
      .map(({ id }) => id);
  const isFull = (id: string): boolean => members.isFull(id);
  const { resume } = copier(store, { box: self, isFull, others }, nobody);
  return watchDamage({ store, resume, warn });
};
