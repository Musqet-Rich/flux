import type { LogStore } from '../log/log-store.ts';
import { settingOf } from '../session/setting-of.ts';

// Who leads whom, for all that anybody asks here.
export interface Teams {
  readonly managers: readonly string[];
  // Of each session those above it, the nearest first.
  readonly above: ReadonlyMap<string, readonly string[]>;
  // Those that were Director. What comes back unread to one of them waits for the Director of now.
  readonly former: ReadonlySet<string>;
}

const isLead = ({ reportsTo }: { readonly reportsTo: string }): boolean => reportsTo === 'director';

export const teamsIn = (log: LogStore): Teams => {
  const director = settingOf(log, { sort: 'director' });
  const top = director === null ? [] : [director];
  const all = log.values('session.created').flatMap(({ session, body: { reportsTo } }) => {
    if (session === undefined || typeof reportsTo !== 'string') return [];
    return [{ session, reportsTo }];
  });
  const former = log
    .directors()
    .flatMap(({ body: { value } }) =>
      typeof value === 'string' && value !== director ? [[value, top] as const] : [],
    );
  return {
    former: new Set(former.map(([session]) => session)),
    managers: [...top, ...all.filter((one) => isLead(one)).map(({ session }) => session)],
    above: new Map([
      ...former,
      ...all.map((one) => [one.session, isLead(one) ? top : [one.reportsTo, ...top]] as const),
    ]),
  };
};
