import type { FrameError, Method, Requests } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { Members } from '../members/members.ts';
import type { Holdings } from '../open-holdings.ts';
import { inParts } from './in-parts.ts';
import type { KeptRows } from './kept-rows.ts';
import { longSettled } from './long-settled.ts';
import { refusal as no } from './refusal.ts';
import { sessionCost } from './session-cost.ts';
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
  rows: KeptRows;
  members: Members;
  others: Pick<Holdings['others'], 'of' | 'watch'>;
  details: Pick<Holdings['details'], 'piece'>;
  attachments: Pick<Holdings['attachments'], 'piece' | 'put'>;
  repos: Pick<Holdings['repos'], 'list' | 'changes' | 'change' | 'files' | 'leaving' | 'standing'>;
  // Whether a command of the terminal still runs in this folder.
  hasCommand: (folder: string) => boolean;
  search: Pick<Holdings['search'], 'asker'>;
  accountWishes: Pick<Holdings['accountWishes'], 'ask'>;
  now: () => number;
}

// For so long a deleted one can be brought back (1-log, 3.7).
const deletedFor = 7 * 24 * 60 * 60 * 1000;

const list = ({ rows: kept, now }: ReadsFrom): Answered<'sessions.list'> => {
  const time = now();
  const rows = kept
    .all()
    .filter((row) =>
      typeof row.deleted === 'number'
        ? row.deleted + deletedFor > time
        : longSettled(row, time).unlisted !== true,
    );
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
  const { entries, seen, older, beside, besideCut } =
    params.newer === true && isIncomplete(params.session)
      ? { entries: [], seen: params.seen, older: true, beside: [], besideCut: undefined }
      : found;
  // The three share the size of a part.
  const all = Object.entries({ queue, beside, entries }).flatMap(([of, texts = []]) =>
    texts.map((text) => ({ text, of })),
  );
  const textsOf = (part: typeof all, of: string): string[] =>
    part.filter((one) => one.of === of).map(({ text }) => text);
  return {
    parts: inParts(all).map((part) => ({
      entries: textsOf(part, 'entries'),
      seen,
      older,
      queue: queue && textsOf(part, 'queue'),
      beside: textsOf(part, 'beside'),
      besideCut,
    })),
  };
};

// The details of past turns, and files that came with messages. A pack comes with its slice.
const detail = (
  { details, attachments }: ReadsFrom,
  { sort, id, from, turn }: Requests['detail.get']['params'],
): Answered<'detail.get'> => {
  const pieceOf = {
    tools: () => details.piece('tools', id, from),
    text: () => details.piece('text', id, from, turn),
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
  'session.cost': (params) => sessionCost(from.store, from.members.isFull, params),
  'session.leave': () => ({ parts: [{}] }),
  'detail.get': (params) => detail(from, params),
});
