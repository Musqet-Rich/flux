import type { LogStore } from '../log/log-store.ts';

export interface DirectorsBefore {
  // All other sessions that ever were it, each once, the last one first.
  readonly sessions: readonly string[];
  // Those whose work this one takes over, the last one first: back to where it had the role itself, or
  // to one that noted something down in its time, as that holds what that one took over. None once this
  // one has noted something down in its own.
  readonly takenOver: readonly string[];
}

interface Term {
  readonly session: string;
  readonly since: number;
}

// Who was Director before this one, which is it now (6-director, 3.1). That there was none for a while
// makes nobody another Director.
export const directorsBefore = (
  log: Pick<LogStore, 'directors' | 'values'>,
  director: string,
): DirectorsBefore => {
  const all = log
    .directors()
    .flatMap(({ body: { value }, stamp }) =>
      typeof value === 'string' ? [{ session: value, stamp }] : [],
    );
  // One that was chosen twice in a row had the role since the first time.
  const terms = all
    .filter(({ session }, at) => all[at + 1]?.session !== session)
    .map(({ session, stamp }): Term => ({ session, since: stamp }));
  const hasNoted = ({ session, since }: Term): boolean =>
    log.values('notes', session).some(({ stamp }) => stamp > since);
  const [own, ...earlier] = terms;
  const again = earlier.findIndex(({ session }) => session === director);
  const between = again === -1 ? earlier : earlier.slice(0, again);
  const last = between.findIndex((one) => hasNoted(one));
  const taken = last === -1 ? between : between.slice(0, last + 1);
  const others = all.map(({ session }) => session).filter((one) => one !== director);
  return {
    sessions: [...new Set(others)],
    takenOver: own && hasNoted(own) ? [] : [...new Set(taken.map(({ session }) => session))],
  };
};
