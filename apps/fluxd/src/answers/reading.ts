import type { FrameError, Method, Requests } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { Members } from '../members/members.ts';
import { boxPresences } from './box-presences.ts';
import { inParts } from './in-parts.ts';
import { sessionRows } from './session-rows.ts';

// An answer in one or more parts, or why there is none.
export type Answered<M extends Method = Method> =
  | { parts: Requests[M]['result'][] }
  | { error: FrameError };

// One for each method this box can answer. What is asked is well made by then.
export type Methods = { [M in Method]?: (params: Requests[M]['params']) => Answered<M> };

export interface ReadsFrom {
  // This box.
  self: string;
  store: LogStore;
  members: Members;
  now: () => number;
}

const no = (code: string, text: string): { error: FrameError } => ({ error: { code, text } });

// For so long a session that was settled by hand stays in the list (1-log, 3.3).
const settledFor = 30 * 24 * 60 * 60 * 1000;

const list = ({ store, now }: ReadsFrom): Answered<'sessions.list'> => {
  const since = now() - settledFor;
  const rows = sessionRows(store).filter(({ place, active, queued }) => {
    const isOld = place?.place === 'settled' && (place.at ?? Infinity) < since && active < since;
    return !isOld || queued > 0;
  });
  return { parts: inParts(rows).map((sessions) => ({ sessions })) };
};

const values = ({ store, self, members, now }: ReadsFrom): Answered<'values.list'> => {
  // Never what notifications are signed with and sent to.
  const kinds = ['setting', 'box.info', 'account', 'account.state', 'account.using'] as const;
  const texts = kinds.flatMap((kind) => store.values(kind).map(({ text }) => text));
  const boxes = boxPresences(members, self, now());
  return {
    parts: inParts(texts).map((entries, at) => ({ entries, boxes: at === 0 ? boxes : [] })),
  };
};

const page = (
  { store }: ReadsFrom,
  params: Requests['session.page']['params'],
): Answered<'session.page'> => {
  const found = store.page(params);
  if (found === 'behind') return no('behind', 'this box holds less than you have seen');
  if (store.values('session.created', params.session).length === 0) {
    return no('not_found', 'there is no such session');
  }
  if (found === 'unknown_place') return no('not_found', 'there is no such entry');
  const { entries, queue, seen, older } = found;
  // The two share the size of a part.
  const all = [
    ...(queue ?? []).map((text) => ({ text, waits: true })),
    ...entries.map((text) => ({ text, waits: false })),
  ];
  const textsOf = (part: typeof all, waits: boolean): string[] =>
    part.filter((one) => one.waits === waits).map(({ text }) => text);
  return {
    parts: inParts(all).map((part) => ({
      entries: textsOf(part, false),
      seen,
      older,
      queue: queue && textsOf(part, true),
    })),
  };
};

// What an app can read of this box.
export const reading = (from: ReadsFrom): Methods => ({
  'sessions.list': () => list(from),
  'values.list': () => values(from),
  'session.page': (params) => page(from, params),
  'session.leave': () => ({ parts: [{}] }),
  // Nothing is kept yet that it could give: the details of past turns come with their slice.
  'detail.get': () => no('not_found', 'this box does not have that'),
});
