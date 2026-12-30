import type { FrameError, Method, Requests } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { Members } from '../members/members.ts';
import type { Holdings } from '../open-holdings.ts';
import { inParts } from './in-parts.ts';
import { refusal as no } from './refusal.ts';
import { sessionCost } from './session-cost.ts';
import { sessionRows } from './session-rows.ts';
import { valuesAnswer } from './values-answer.ts';

// An answer in one or more parts, or why there is none. `later`: it takes a while, and the questions
// after it do not wait for it.
export type Answered<M extends Method = Method> =
  | { parts: Requests[M]['result'][] }
  | { error: FrameError }
  | { later: Promise<{ parts: Requests[M]['result'][] } | { error: FrameError }> };

// One for each method this box can answer. What is asked is well made by then.
export type Methods = { [M in Method]?: (params: Requests[M]['params']) => Answered<M> };

export interface ReadsFrom {
  // This box.
  self: string;
  store: LogStore;
  members: Members;
  details: Pick<Holdings['details'], 'piece'>;
  attachments: Pick<Holdings['attachments'], 'piece' | 'put'>;
  repos: Pick<Holdings['repos'], 'list' | 'changes' | 'change' | 'files' | 'leaving'>;
  // Whether a command of the terminal still runs in this folder.
  hasCommand: (folder: string) => boolean;
  search: Pick<Holdings['search'], 'asker'>;
  now: () => number;
}

// For so long a session that was settled by hand stays in the list (1-log, 3.3).
const settledFor = 30 * 24 * 60 * 60 * 1000;

// For so long a deleted one can be brought back (1-log, 3.7).
const deletedFor = 7 * 24 * 60 * 60 * 1000;

const list = ({ store, now }: ReadsFrom): Answered<'sessions.list'> => {
  const since = now() - settledFor;
  const rows = sessionRows(store).filter(({ place, active, queued, deleted }) => {
    if (typeof deleted === 'number') return deleted + deletedFor > now();
    const isOld = place?.place === 'settled' && (place.at ?? Infinity) < since && active < since;
    return !isOld || queued > 0;
  });
  return { parts: inParts(rows).map((sessions) => ({ sessions })) };
};

const page = (
  { store }: ReadsFrom,
  isIncomplete: (session: string) => boolean,
  params: Requests['session.page']['params'],
): Answered<'session.page'> => {
  const found = store.page(params);
  if (found === 'behind') return no('behind', 'this box holds less than you have seen');
  if (store.values('session.created', params.session).length === 0) {
    return no('not_found', 'there is no such session');
  }
  if (found === 'unknown_place') return no('not_found', 'there is no such entry');
  const { queue } = found;
  // As if there were more new ones than a page holds: the app drops what it has and loads the end.
  const { entries, seen, older } =
    params.newer === true && isIncomplete(params.session)
      ? { entries: [], seen: params.seen, older: true }
      : found;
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

// The details of past turns, and files that came with messages. A pack comes with its slice.
const detail = (
  { details, attachments }: ReadsFrom,
  { sort, id, from }: Requests['detail.get']['params'],
): Answered<'detail.get'> => {
  const pieceOf = {
    tools: () => details.piece('tools', id, from),
    text: () => details.piece('text', id, from),
    attachment: () => attachments.piece(id, from),
  };
  const piece = sort === 'pack' ? undefined : pieceOf[sort]();
  return piece === undefined ? no('not_found', 'this box does not have that') : { parts: [piece] };
};

// What an app can read of this box. `isIncomplete`: whether it may lack something of this session
// that is not newer than what it has seen.
export const reading = (from: ReadsFrom, isIncomplete: (session: string) => boolean): Methods => ({
  'sessions.list': () => list(from),
  'values.list': () => valuesAnswer(from),
  'session.page': (params) => page(from, isIncomplete, params),
  'session.cost': (params) => sessionCost(from.store, params),
  'session.leave': () => ({ parts: [{}] }),
  'detail.get': (params) => detail(from, params),
});
