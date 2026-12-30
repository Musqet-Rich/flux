import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { KeptText } from './kept-text.ts';

// The teams that are unfolded in the list, by the session they are below. This device keeps them.
export interface OpenTeams extends Watched<ReadonlySet<string>> {
  set: (session: string, isOpen: boolean) => void;
}

// There is mostly one, that of the Director. Those of sessions long gone fall out in time.
const most = 20;

export const openTeams = (kept: KeptText): OpenTeams => {
  const state = watched<ReadonlySet<string>>(
    new Set((kept.now() ?? '').split(' ').filter((one) => one !== '')),
  );
  return {
    now: state.now,
    watch: state.watch,
    set: (session, isOpen) => {
      const others = [...state.now()].filter((one) => one !== session);
      const next = isOpen ? [...others, session].slice(-most) : others;
      kept.set(next.join(' '));
      state.set(new Set(next));
    },
  };
};
