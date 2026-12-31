import { ofKind } from './entries-in.ts';
import { isGiven, isWake, type Tried, type Way } from './trial-ways.ts';

const minute = 60_000;
const hour = 60 * minute;
// So many wakes in an hour make the pause longer.
const many = 10;
// More turns than that in an hour, begun by Flux itself for anything but a wake, are a loop of some kind.
const mostOwn = 20;

// Two minutes lie between any two wakes that a manager read, or whose turn failed. Once there were 10 in an
// hour it is 5, but not for what is urgent.
const between = ({ entries, team }: Tried, ways: readonly Way[]): string[] => {
  const urgent = new Set(
    ofKind(entries, 'report')
      .filter(
        ({ body: { kind, needs } }) =>
          kind === 'question' || kind === 'blocked' || needs === 'operator',
      )
      .map(({ body }) => body.id),
  );
  const wakes = ways.filter(
    (way) =>
      isWake(way) &&
      way.was.includes('given') &&
      (way.body.status === 'given' || (way.body.turn ?? null) !== null),
  );
  return [...team.directors, ...team.members.keys()].flatMap((manager) => {
    const its = wakes.filter(({ session }) => session === manager);
    return its.slice(1).flatMap(({ id, time, body }, at) => {
      const last = Number(its[at]?.time);
      const tenth = its[at + 1 - many]?.time ?? -Infinity;
      const isUrgent = (body.reports ?? []).some((one) => urgent.has(one.id));
      const isLonger = !isUrgent && time < tenth + hour;
      return time - last >= (isLonger ? 5 : 2) * minute
        ? []
        : [
            `wake ${id} came after ${String(time - last)} ms${isLonger ? ', the 11th in an hour' : ''}`,
          ];
    });
  });
};

// What nobody asked for: "carry on", and whatever may come later. News of a pull request its agent asked for,
// each time anew, and `trial-waits.ts` has one message for each wait.
const ofFlux = ({ read }: Tried, ways: readonly Way[]): string[] => {
  const known = new Set(read);
  const its = ways.filter(
    (way) =>
      known.has(way.id) &&
      way.body.from === 'flux' &&
      way.body.what !== 'pull_request' &&
      !isWake(way) &&
      isGiven(way),
  );
  return [...Map.groupBy(its, ({ session }) => session)].flatMap(([session, all]) => {
    const isLoop = all.some(({ time }, at) => time - (all[at - mostOwn]?.time ?? -Infinity) < hour);
    return isLoop ? [`Flux began over ${String(mostOwn)} turns of ${session} in an hour`] : [];
  });
};

// How often Flux has an agent begin a turn that no person and no manager asked for.
export const trialPauses = (tried: Tried, ways: readonly Way[]): string[] => [
  ...between(tried, ways),
  ...ofFlux(tried, ways),
];
