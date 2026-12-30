// The rules of 6-director 3.3 a second time: slow, plain, and from a list of what happened instead of
// the log. Only for tests, which hold the real ones against it.

const minute = 60_000;

interface Base {
  readonly at: number;
}
export interface Reported extends Base {
  readonly what: 'report';
  readonly of: string;
  readonly id: string;
  readonly kind: string;
  readonly needs: string;
  // The Stop that it tells of.
  readonly stop?: Stopped;
}
export interface Stopped extends Base {
  readonly what: 'stop';
  readonly of: string;
  readonly by: string;
}
export interface Given extends Base {
  readonly what: 'given';
  readonly id: string;
  readonly to: string;
  readonly reports: readonly string[];
  readonly orders: readonly string[];
  readonly isRest: boolean;
  isBack: boolean;
}
type Failed = Base & {
  readonly what: 'order';
  readonly by: string;
  readonly id: string;
  readonly wakes: boolean;
};
type Wrote = Base & { readonly what: 'wrote'; readonly to: string };
type State = Base & { readonly what: 'state'; readonly of: string; readonly run: string };
export type Happened = Reported | Stopped | Given | Failed | Wrote | State;

export interface Plain {
  readonly reports: readonly string[];
  readonly orders: readonly string[];
  // Of each that is at rest: its id, and the question that has no answer.
  readonly resting: readonly (readonly [string, string | undefined])[];
}

const ofWhat = <W extends Happened['what']>(
  all: readonly Happened[],
  what: W,
): Extract<Happened, { what: W }>[] =>
  all.filter((one): one is Extract<Happened, { what: W }> => one.what === what);

// All that happened so far, and who reports to whom.
export interface Known {
  readonly all: readonly Happened[];
  readonly team: ReadonlyMap<string, readonly string[]>;
}

const since = ({ all }: Known, session: string): readonly Happened[] =>
  all.slice(all.findLastIndex((one) => one.what === 'wrote' && one.to === session) + 1);

// By whom, if nobody wrote to it since.
const stoppedBy = (known: Known, session: string): string[] =>
  ofWhat(since(known, session), 'stop')
    .filter((one) => one.of === session)
    .map(({ by }) => by);

const isStopped = (known: Known, session: string): boolean =>
  stoppedBy(known, session).some((by) => by === 'operator');

const runOf = ({ all }: Known, session: string): string | undefined =>
  ofWhat(all, 'state').findLast((one) => one.of === session)?.run;

const givenTo = ({ all }: Known, manager: string): Given[] =>
  ofWhat(all, 'given').filter((one) => one.to === manager && !one.isBack);

const isQuestion = ({ kind }: Reported): boolean => kind === 'question' || kind === 'blocked';
const isUrgent = (one: Reported): boolean => isQuestion(one) || one.needs === 'operator';
const needsSomebody = (one: Reported): boolean => isUrgent(one) || one.needs === 'manager';

const waiting = (known: Known, manager: string): Reported[] => {
  const given = new Set(givenTo(known, manager).flatMap(({ reports }) => reports));
  return ofWhat(known.all, 'report').filter(
    ({ of, id }) => known.team.get(manager)?.includes(of) === true && !given.has(id),
  );
};

const isCause = (known: Known, manager: string, one: Reported): boolean => {
  if (one.kind === 'progress' && one.needs === 'none') return false;
  return !isStopped(known, one.of) && one.stop?.by !== 'operator' && one.stop?.by !== manager;
};

// Since when it is at rest, or never.
const restsSince = (known: Known, session: string): number => {
  if (runOf(known, session) === 'working') return Infinity;
  const own = known.all.filter(
    (one) =>
      (one.what === 'wrote' && one.to === session) ||
      ((one.what === 'state' || one.what === 'stop') && one.of === session),
  );
  const below = (known.team.get(session) ?? []).map((one) => restsSince(known, one));
  return Math.max(...own.map(({ at }) => at), ...below);
};

const openQuestion = (known: Known, session: string): string | undefined =>
  ofWhat(since(known, session), 'report').findLast((one) => one.of === session && isQuestion(one))
    ?.id;

const restingFor = (known: Known, manager: string, now: number): Plain['resting'] =>
  (known.team.get(manager) ?? [])
    .filter((one) => !isStopped(known, one) && now - restsSince(known, one) >= 30 * minute)
    .map((one) => [one, openQuestion(known, one)] as const)
    .filter(
      ([one, asks]) => asks !== undefined || waiting(known, manager).some(({ of }) => of === one),
    );

// Whether the last wakes hold back the next.
const isHeld = (known: Known, manager: string, now: number, urgent: boolean): boolean => {
  const wakes = givenTo(known, manager).map(({ at }) => at);
  const isMuch = wakes.filter((at) => now - at < 60 * minute).length >= 10;
  return now - Math.max(-Infinity, ...wakes) < (isMuch && !urgent ? 5 : 2) * minute;
};

// Whether the last thing that opened a turn of it told of the rest, or was only just now.
const heardOfRest = ({ all }: Known, manager: string, now: number): boolean => {
  const last = all.findLast(
    (one) =>
      (one.what === 'given' && one.to === manager && !one.isBack) ||
      (one.what === 'wrote' && one.to === manager),
  );
  if (!last) return false;
  return now - last.at < 30 * minute || (last.what === 'given' && last.isRest);
};

// What a manager is to be woken with at this time, if at all.
export const plainWakes = (known: Known, manager: string, now: number): Plain | undefined => {
  if (runOf(known, manager) === 'working' || stoppedBy(known, manager).length > 0) return undefined;
  const reports = waiting(known, manager);
  const told = new Set(givenTo(known, manager).flatMap((one) => one.orders));
  const orders = ofWhat(known.all, 'order').filter(
    (one) => one.by === manager && !told.has(one.id),
  );
  const holds = {
    reports: [
      ...reports.filter((one) => needsSomebody(one)),
      ...[
        ...reports.filter((one) => !needsSomebody(one) && isCause(known, manager, one)),
        ...reports.filter((one) => !needsSomebody(one) && !isCause(known, manager, one)),
      ].slice(0, 20),
    ].map(({ id }) => id),
    orders: orders.slice(0, 20).map(({ id }) => id),
  };
  const causes = reports.filter((one) => isCause(known, manager, one));
  const all = [...causes, ...orders.filter(({ wakes }) => wakes)];
  if (all.length > 0) {
    const isDue = all.some(({ at }) => now - at >= 5000);
    const urgent = causes.some((one) => isUrgent(one));
    return isDue && !isHeld(known, manager, now, urgent) ? { ...holds, resting: [] } : undefined;
  }
  if (runOf(known, manager) === 'asks' || isHeld(known, manager, now, false)) return undefined;
  if (heardOfRest(known, manager, now)) return undefined;
  const resting = restingFor(known, manager, now);
  return resting.length > 0 ? { ...holds, resting } : undefined;
};
