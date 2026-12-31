import type { QueueItem } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import { isGiven, isWake, type Tried, type Way } from './trial-ways.ts';

// Each order of a manager that came to nothing is told to that manager, and only once. One that is Director
// no more may not have been: the next one reads of it.
const orders = ({ entries, team }: Tried, ways: readonly Way[]): string[] => {
  const ended = new Map<string, string>();
  for (const { body } of ofKind(entries, 'command.result')) {
    if (body.state !== 'started' && !ended.has(body.id)) ended.set(body.id, body.state);
  }
  const last = ofKind(entries, 'setting').findLast(({ body }) => body.name === 'director')?.body
    .value;
  return ofKind(entries, 'command').flatMap(({ body: { id, by } }) => {
    if (!by.startsWith('session:') || (ended.get(id) ?? 'done') === 'done') return [];
    const naming = ways.filter(
      (way) => isGiven(way) && (way.body.orders ?? []).some((one) => one.id === id),
    );
    const isFormer = team.directors.some((one) => one !== last && by === `session:${one}`);
    const isRight =
      (naming.length === 1 || (isFormer && naming.length === 0)) &&
      naming.every(({ session }) => by === `session:${session}`);
    return isRight ? [] : [`order ${id} of ${by} is told ${String(naming.length)} times`];
  });
};

// A wake names something that weighs, or tells of members at rest. That one never follows another.
const causes = ({ entries }: Tried, ways: readonly Way[]): string[] => {
  const weighs = new Set(
    ofKind(entries, 'report')
      .filter(({ body }) => body.kind !== 'progress' || body.needs !== 'none')
      .map(({ body }) => body.id),
  );
  const texts = new Map(ofKind(entries, 'msg.user').map(({ body }) => [body.id, body.text]));
  const isOfRest = ({ body }: Way): boolean =>
    (body.orders ?? []).length === 0 &&
    // A Lead that is stuck is a cause for the Director.
    (body.stuck ?? []).length === 0 &&
    !(body.reports ?? []).some(({ id }) => weighs.has(id));
  const last = new Map<string, boolean>();
  const inTurn = ways.filter((way) => isGiven(way)).toSorted((a, b) => a.at - b.at);
  return inTurn.flatMap((way) => {
    const { id, session } = way;
    const isAgain = last.get(session) === true;
    const isRest = isWake(way) && isOfRest(way);
    last.set(session, isRest);
    if (!isRest) return [];
    if (!/at rest|still waiting/iu.test(texts.get(id) ?? '')) return [`wake ${id} has no cause`];
    return isAgain ? [`wake ${id} tells of the same rest again`] : [];
  });
};

// What somebody wrote goes before any wake.
const first = ({ entries }: Tried): string[] => {
  const now = new Map<string, { readonly of: string | undefined; readonly body: QueueItem }>();
  return ofKind(entries, 'queue').flatMap(({ session, body }) => {
    now.set(body.id, { of: session, body });
    if (body.what !== 'wake' || body.status !== 'given') return [];
    return [...now.values()]
      .filter((one) => one.of === session && ['waiting', 'held'].includes(one.body.status))
      .filter((one) => one.body.onlyToKnow !== true)
      .map((one) => `wake ${body.id} went before ${one.body.id}`);
  });
};

// A Director is told once that a Lead gets nothing, until that one was given something again.
const stuckAgain = ({ entries }: Tried, ways: readonly Way[]): string[] => {
  // One that came back unread told it to nobody.
  const told = new Set(ways.filter((way) => isGiven(way)).map(({ id }) => id));
  // Of each Lead by which item each Director was told. One that takes a handover along is written twice.
  const by = new Map<string, Map<string, string>>();
  return ofKind(entries, 'queue').flatMap(({ session = '', body }) => {
    const { id, status, stuck, onlyToKnow } = body;
    if (status !== 'given') return [];
    if (onlyToKnow !== true) by.delete(session);
    if (!told.has(id)) return [];
    return (stuck ?? []).flatMap((lead) => {
      const its = by.get(lead.id) ?? new Map<string, string>();
      by.set(lead.id, its);
      const isAgain = (its.get(session) ?? id) !== id;
      its.set(session, id);
      return isAgain ? [`${id} tells again that ${lead.id} gets nothing`] : [];
    });
  });
};

// Why a wake was given, and what it told.
export const trialCauses = (tried: Tried, ways: readonly Way[]): string[] => [
  ...orders(tried, ways),
  ...causes(tried, ways),
  ...first(tried),
  ...stuckAgain(tried, ways),
];
