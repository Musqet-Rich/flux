import { titleText } from '../list/title-text.ts';
import { boxInfo } from '../model/box-info.ts';
import type { UnderView } from '../new/under-whom.ts';
import { underWhom } from '../new/under-whom.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useSettledTap } from './useSettledTap.ts';
import { useTeam } from './useTeam.ts';
import { useWatched } from './useWatched.ts';

export interface NewUnder extends UnderView {
  pick: (value: string | null) => void;
  // The title of the Director that there is now.
  director: string | undefined;
  // Does it, but not if the choice went a moment ago, as whom a session reports to is for good, nor if
  // it would take the place of another Director than a moment ago. That has to be read first.
  unlessJustLost: (act: () => void) => void;
}

// Whom a session that is not there yet is to report to. `agent`: the kind it will be. `box`: where.
export const useNewUnder = (
  { connection, fresh }: Pick<AppParts, 'connection' | 'fresh'>,
  { agent, box }: { agent: string; box: string | undefined },
): NewUnder => {
  const { values } = useWatched(connection.values);
  const team = useTeam({ connection });
  const canDirect = boxInfo(values, box ?? '')?.features?.includes('open-director') === true;
  const view = underWhom.view(team, { agent, canDirect }, useWatched(fresh.under));
  const isLost = view.note !== undefined && view.under === undefined;
  const { take } = useSettledTap(view.note ?? '');
  return {
    ...view,
    pick: fresh.under.set,
    director: team.director && titleText(team.director.title),
    unlessJustLost: (act) => {
      if (isLost || view.under?.asDirector) take(act);
      else act();
    },
  };
};
