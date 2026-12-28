import type { Requests } from '@flux/protocol';
import { carryOver } from '@flux/protocol';
import { isDeepStrictEqual } from 'node:util';

import type { LogStore } from '../log/log-store.ts';
import type { Answered } from './reading.ts';

type Change = Requests['value.set']['params'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const fieldOf = (body: unknown, name: string): unknown => (isRecord(body) ? body[name] : undefined);

// What sets two values of one of these kinds apart. A session is deleted or not, and has no more
// than one of that kind.
const nameOf = (kind: Change['kind'], body: unknown): unknown =>
  fieldOf(body, kind === 'account' ? 'id' : 'name');

// When a session was put somewhere is filled in by the box, by its own clock (4-session-life, 2.3).
const withTime = ({ kind, body }: Change, at: unknown): Record<string, unknown> =>
  kind === 'session.mark' && body['name'] === 'place' && isRecord(body['value'])
    ? { ...body, value: { ...body['value'], at } }
    : body;

// Changes a value (2-messages-versions, 3.3). One that is newer than the one the app saw stands, and
// a repeat of the same request is answered without writing.
export const setValue = (
  { store, now }: { store: LogStore; now: () => number },
  change: Change,
): Answered<'value.set'> => {
  const { kind, session, body, stamp } = change;
  if (session !== undefined && store.values('session.created', session).length === 0) {
    return { error: { code: 'not_found', text: 'there is no such session' } };
  }
  const force = store
    .values(kind, session)
    .find((one) => nameOf(kind, one.body) === nameOf(kind, body));
  if (force !== undefined && force.stamp !== stamp) {
    const at = fieldOf(fieldOf(force.body, 'value'), 'at');
    const wanted = carryOver.intoChanged(force.body, withTime(change, at));
    const isRepeat = force.stamp > (stamp ?? -1) && isDeepStrictEqual(wanted, force.body);
    if (isRepeat) return { parts: [{ stamp: force.stamp }] };
    const text = 'this value has changed since';
    return { error: { code: 'newer', text, entry: force.text } };
  }
  const [written] = store.append([
    { kind, body: withTime(change, now()), ...(session === undefined ? {} : { session }) },
  ]);
  return written === undefined
    ? { error: { code: 'failed', text: 'nothing was written' } }
    : { parts: [{ stamp: written.stamp }] };
};
