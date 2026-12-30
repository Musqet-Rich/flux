import type { FrameError, Requests } from '@flux/protocol';
import { carryOver } from '@flux/protocol';

import type { PretendLog } from './pretend-log.ts';
import type { PretendTeam } from './pretend-team.ts';

type Change = Requests['value.set']['params'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isSame = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((one, at) => isSame(one, b[at]));
  }
  if (!isRecord(a) || !isRecord(b)) return a === b;
  const names = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...names].every((name) => isSame(a[name], b[name]));
};

// What sets two values of these kinds apart.
const nameOf = (kind: Change['kind'], body: object): unknown =>
  new Map(Object.entries(body)).get(kind === 'account' ? 'id' : 'name');

// When a place in the inbox was set is filled in by the box, by its own clock (4-session-life, 2.3).
const withTime = ({ kind, body }: Change, at: unknown): Record<string, unknown> =>
  kind === 'session.mark' && body['name'] === 'place' && isRecord(body['value'])
    ? { ...body, value: { ...body['value'], at } }
    : body;

const timeOf = (body: unknown): unknown =>
  isRecord(body) && isRecord(body['value']) ? body['value']['at'] : null;

export type Changed =
  // `written`: the text, if this was not a repeat.
  { stamp: number; written?: string } | { error: FrameError };

// Changes a value (2-messages-versions, 3.3). One that is newer than the one the app saw stands,
// and a repeat of the same request is answered without writing.
export const pretendChange = (
  log: PretendLog,
  team: PretendTeam,
  change: Change,
  now: number,
): Changed => {
  const { kind, session, body, stamp } = change;
  const force = log
    .inForce(kind, session)
    .find((one) => nameOf(kind, one.body) === nameOf(kind, body));
  if (force !== undefined && force.stamp !== stamp) {
    const wanted = carryOver.intoChanged(force.body, withTime(change, timeOf(force.body)));
    if (force.stamp > (stamp ?? -1) && isSame(wanted, force.body)) return { stamp: force.stamp };
    const text = 'this value has changed since';
    return { error: { code: 'newer', text, entry: force.text } };
  }
  const why = team.whyNotChanged(change);
  if (why !== undefined) return { error: { code: 'not_allowed', text: why } };
  const written = log.change(
    kind,
    carryOver.intoChanged(force?.body, withTime(change, now)),
    session,
  );
  if (written === undefined) {
    return { error: { code: 'bad_request', text: 'this value makes no sense' } };
  }
  return { stamp: log.newestStamp(), written };
};
