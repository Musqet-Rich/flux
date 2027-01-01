import type { Place } from './fields.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// The earlier message of the same session that a message answers. Whoever sends it names the `entry` and
// no more. The owner of the session writes the rest from its own log when it takes the message, and
// nothing that came with it, so the words stay with the message whatever becomes of that entry.
export interface Reply {
  entry: Place;
  // `agent`, or as in the queue: `operator` or `session:<id>`.
  from?: string | null | undefined;
  // Missing or `null` from the owner: it has no such message.
  text?: string | null | undefined;
  // `text` is only its beginning.
  isCut?: boolean | null | undefined;
}

const { isShape, isMaybe, isBoolean, isString } = guards;
const asSession = 'session:';

const isFrom = (value: unknown): value is string =>
  value === 'agent' ||
  value === 'operator' ||
  (isString(value) && value.startsWith(asSession) && ids.isSession(value.slice(asSession.length)));

export const reply: Guard<Reply> = isShape<Reply>({
  entry: fields.isPlace,
  from: isMaybe(isFrom),
  text: isMaybe(fields.isWords),
  isCut: isMaybe(isBoolean),
});
