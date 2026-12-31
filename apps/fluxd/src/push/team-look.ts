import type { LogStore } from '../log/log-store.ts';
import type { PushFile } from './push-file.ts';
import { stuckKey } from './stuck-key.ts';
import type { StuckRings } from './stuck-rings.ts';

export interface TeamLookOptions {
  store: LogStore;
  file: Pick<PushFile, 'reason' | 'notice'>;
  now: () => number;
  // Sees what has become of these sessions.
  see: (sessions: Iterable<string>) => void;
  stuck: StuckRings['now'];
}

const minute = 60_000;

// The members of teams that need somebody. Every session that ever was is in the log, and only these can
// come to ring by what becomes of their manager.
const inNeed = (store: LogStore): string[] => {
  const needs = new Set(
    store
      .values('session.state')
      .flatMap(({ session, body }) => (body.run === 'needs_you' ? (session ?? []) : [])),
  );
  return store
    .values('session.created')
    .flatMap(({ session = '', body }) =>
      typeof body.reportsTo === 'string' && needs.has(session) ? session : [],
    );
};

// Once a minute, what no word about a session itself tells of: that its manager is gone, or that a
// manager gets nothing.
export const teamLook = ({ store, file, now, see, stuck }: TeamLookOptions): (() => void) => {
  let looked = -Infinity;
  return () => {
    const passed = now() - looked;
    // A clock that was put back holds nothing up.
    if (passed >= 0 && passed < minute) return;
    looked = now();
    see(inNeed(store));
    for (const { manager, since, given } of stuck()) {
      const session = stuckKey.of(manager);
      if (file.reason(session) !== given) file.notice({ session, since }, now(), given);
    }
  };
};
