import { ofKind } from './entries-in.ts';
import { trialCauses } from './trial-causes.ts';
import { isGiven, isWake, type Tried, type Way, waysOf } from './trial-ways.ts';

const minute = 60_000;

const twice = (ids: readonly string[]): string[] => [
  ...new Set(ids.filter((id, at) => ids.indexOf(id) !== at)),
];

// Each report is named by exactly one item that its manager was given and read.
const reports = (tried: Tried, ways: readonly Way[]): string[] => {
  const ends = ofKind(tried.entries, 'turn.ended').map(({ body }) => body);
  const settled = new Set(ends.flatMap(({ read, unsure }) => read.concat(unsure ?? [])));
  const managerOf = new Map(
    [...tried.team.members].flatMap(([lead, all]) => all.map((one) => [one, lead] as const)),
  );
  return ofKind(tried.entries, 'report').flatMap(({ body: { id }, session = '' }) => {
    const naming = ways.filter(
      (way) => isGiven(way) && (way.body.reports ?? []).some((one) => one.id === id),
    );
    const isRight =
      naming.length === 1 &&
      naming.every((way) => way.session === managerOf.get(session) && settled.has(way.id));
    return isRight ? [] : [`report ${id} of ${session} is named by ${String(naming.length)}`];
  });
};

// Every order and every word of the operator came to its agent, or ran out before, and none came twice.
const words = ({ entries, read }: Tried, ways: readonly Way[]): string[] => {
  const results = new Map(
    ofKind(entries, 'command.result').map(({ body }) => [body.id, body] as const),
  );
  const known = new Set(read);
  const sent = ofKind(entries, 'command')
    .map(({ body }) => body)
    .filter(({ name }) => name === 'session.send');
  const given = new Set(ways.filter((way) => isGiven(way)).map(({ id }) => id));
  return [
    ...twice(read).map((id) => `${id} was read twice`),
    ...sent.flatMap(({ id }) => {
      const { state, code } = results.get(id) ?? {};
      // It ran out while fluxd was gone, and whoever sent it is told so.
      if (code === 'expired') return known.has(id) ? [`${id} ran out and was read`] : [];
      if (state !== 'done') return [`${id} came to ${String(state)}, ${String(code)}`];
      return given.has(id) && known.has(id) ? [] : [`${id} was not read`];
    }),
  ];
};

// Two minutes lie between any two that a manager read, or whose turn failed.
const pauses = (tried: Tried, wakes: readonly Way[]): string[] =>
  [...tried.team.members.keys()].flatMap((manager) => {
    const its = wakes.filter(
      ({ session, body }) =>
        session === manager && (body.status === 'given' || (body.turn ?? null) !== null),
    );
    return its.slice(1).flatMap(({ id, time }, at) => {
      const apart = time - Number(its[at]?.time);
      return apart >= 2 * minute ? [] : [`wake ${id} came after ${String(apart)} ms`];
    });
  });

// After a Stop somebody else has to write to a manager before it is woken again.
const stops = ({ entries }: Tried, wakes: readonly Way[]): string[] =>
  wakes.flatMap(({ id, session, at }) => {
    const before = entries.slice(0, at);
    const its = before.flatMap((one, place) =>
      one.kind === 'command' && one.body.to === session ? [{ place, body: one.body }] : [],
    );
    const done = new Set(
      ofKind(before, 'command.result')
        .filter(({ body }) => body.state === 'done')
        .map(({ body }) => body.id),
    );
    const last = its.findLast(({ body }) => body.name === 'session.stop' && done.has(body.id));
    if (last === undefined) return [];
    const isLetGo = its.some(
      ({ place, body }) => place > last.place && body.name === 'session.send',
    );
    return isLetGo ? [] : [`wake ${id} came to ${session}, which was stopped`];
  });

// What waits names nothing, as it is worked out anew when it goes.
const names = ({ entries }: Tried): string[] =>
  ofKind(entries, 'queue').flatMap(({ body }) =>
    (body.status === 'waiting' || body.status === 'held') && (body.reports ?? []).length > 0
      ? [`${body.id} is ${body.status} and names reports`]
      : [],
  );

// A wake opens a turn of its own, never waits, and never shares a turn that the operator opened.
const turns = (ways: readonly Way[]): string[] =>
  ways.flatMap((way) => {
    const { id, body, was, at } = way;
    if (body.from === 'operator' && (body.reports ?? []).length > 0) return [`${id} has reports`];
    if (!isWake(way)) return [];
    const isWrong = was[0] !== 'given' || was.some((one) => one === 'waiting' || one === 'held');
    const beside = ways.filter(
      (one) => isGiven(way) && isGiven(one) && one.body.turn === body.turn,
    );
    return [
      ...(isWrong ? [`wake ${id} was ${was.join(', ')}`] : []),
      ...(beside.some((one) => one.at < at) ? [`wake ${id} came into a turn`] : []),
    ];
  });

// What is not as 6-director 3.3 has it, if anything.
export const trialRules = (tried: Tried): string[] => {
  const ways = waysOf(tried);
  const wakes = ways.filter((way) => isWake(way) && way.was.includes('given'));
  return [
    ...reports(tried, ways),
    ...words(tried, ways),
    ...pauses(tried, wakes),
    ...stops(tried, wakes),
    ...names(tried),
    ...turns(ways),
    ...trialCauses(tried, ways),
  ];
};
