import { ofKind } from './entries-in.ts';
import { trialCauses } from './trial-causes.ts';
import { trialPauses } from './trial-pauses.ts';
import { trialReports } from './trial-reports.ts';
import { trialRings } from './trial-rings.ts';
import { trialSpeakers } from './trial-speakers.ts';
import { trialTold } from './trial-told.ts';
import { trialWords } from './trial-words.ts';
import { trialWorkRules } from './trial-work-rules.ts';
import { handoverIn, isGiven, isWake, type Tried, type Way, waysOf } from './trial-ways.ts';

// After a Stop somebody has to write to a manager, or have it go on, before it is woken again.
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
      ({ place, body }) =>
        place > last.place && ['session.send', 'session.continue'].includes(body.name),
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

// A wake opens a turn of its own, never waits, and never shares a turn that the operator opened. Only a
// handover brings reports together with the operator's words.
const turns = ({ texts }: Tried, ways: readonly Way[]): string[] =>
  ways.flatMap((way) => {
    const { id, body, was, at } = way;
    const hasReports = (body.reports ?? []).length > 0;
    if (body.from === 'operator' && hasReports && handoverIn(texts.get(id) ?? '') === undefined)
      return [`${id} has reports`];
    if (!isWake(way)) return [];
    const isWrong = was[0] !== 'given' || was.some((one) => one === 'waiting' || one === 'held');
    const beside = ways.filter(
      (one) =>
        isGiven(way) && isGiven(one) && one.body.turn === body.turn && one.body.onlyToKnow !== true,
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
    ...trialReports(tried, ways),
    ...trialTold(tried, ways),
    ...trialWords(tried, ways),
    ...trialPauses(tried, ways),
    ...stops(tried, wakes),
    ...names(tried),
    ...turns(tried, ways),
    ...trialCauses(tried, ways),
    ...trialSpeakers(tried, ways),
    ...trialWorkRules(tried, ways),
    ...trialRings(tried),
  ];
};
