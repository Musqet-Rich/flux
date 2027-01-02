import type { Members as InNetwork } from '../log/copier.ts';
import type { Members } from '../members/members.ts';
import type { BoxesAwake } from './boxes-awake.ts';

export interface InNetworkOptions {
  // This box.
  readonly self: string;
  readonly members: Pick<Members, 'all' | 'isFull'>;
  readonly others: Pick<BoxesAwake, 'of' | 'watch'>;
}

// Who is in the network, for whoever copies the log.
export const inNetwork = ({ self, members, others }: InNetworkOptions): InNetwork => ({
  box: self,
  isFull: (id) => members.isFull(id),
  others: () =>
    members
      .all()
      .filter(({ id, standing }) => id !== self && standing !== 'removed')
      .map(({ id }) => id),
  // Nothing is known of one that has not said hello since this box started.
  cannotCopy: (id) => others.of(id)?.features?.includes('boxes') === false,
});
