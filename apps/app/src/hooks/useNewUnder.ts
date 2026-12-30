import type { UnderView } from '../new/under-whom.ts';
import { underWhom } from '../new/under-whom.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useTeam } from './useTeam.ts';
import { useWatched } from './useWatched.ts';

export interface NewUnder extends UnderView {
  pick: (value: string | null) => void;
}

// Whom a session that is not there yet is to report to. `agent`: the kind it will be.
export const useNewUnder = (
  { connection, fresh }: Pick<AppParts, 'connection' | 'fresh'>,
  agent: string,
): NewUnder => ({
  ...underWhom.view(useTeam({ connection }), agent, useWatched(fresh.under)),
  pick: fresh.under.set,
});
