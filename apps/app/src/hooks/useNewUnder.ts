import type { UnderView } from '../new/under-whom.ts';
import { underWhom } from '../new/under-whom.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useSettledTap } from './useSettledTap.ts';
import { useTeam } from './useTeam.ts';
import { useWatched } from './useWatched.ts';

export interface NewUnder extends UnderView {
  pick: (value: string | null) => void;
  // Does it, but not if the choice went a moment ago: whom a session reports to is for good, so that has
  // to be read first.
  unlessJustLost: (act: () => void) => void;
}

// Whom a session that is not there yet is to report to. `agent`: the kind it will be.
export const useNewUnder = (
  { connection, fresh }: Pick<AppParts, 'connection' | 'fresh'>,
  agent: string,
): NewUnder => {
  const view = underWhom.view(useTeam({ connection }), agent, useWatched(fresh.under));
  const isLost = view.note !== undefined && view.under === undefined;
  const { take } = useSettledTap(view.note ?? '');
  return {
    ...view,
    pick: fresh.under.set,
    unlessJustLost: (act) => {
      if (isLost) take(act);
      else act();
    },
  };
};
