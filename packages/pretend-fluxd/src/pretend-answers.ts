import type { BoxPresence, Entry, FrameError, KnownEntry, Method, Requests } from '@flux/protocol';

import type { LongTexts } from './long-texts.ts';
import { madeUpRepos } from './made-up-repos.ts';
import { network } from './network.ts';
import type { PretendDetails } from './pretend-details.ts';
import type { PretendFiles } from './pretend-files.ts';
import { pretendFolders } from './pretend-folders.ts';
import type { PretendLog } from './pretend-log.ts';
import type { PretendSessions } from './pretend-sessions.ts';
import { pretendWorktree } from './pretend-worktree.ts';

// An answer in one or more parts, or why there is none.
export type Answered<M extends Method> = { parts: Requests[M]['result'][] } | { error: FrameError };

export interface AnswersFrom {
  log: PretendLog;
  sessions: PretendSessions;
  boxes: BoxPresence[];
  // Bytes in one part.
  partSize: number;
  // Whether it is told to hold less than anyone has seen.
  isBehind: boolean;
}

const pageSize = 50;

const no = (code: string, text: string): { error: FrameError } => ({ error: { code, text } });

const inParts = <T>(items: readonly T[], size: number): T[][] => {
  const parts: T[][] = [[]];
  let left = size;
  for (const item of items) {
    const { length } = new TextEncoder().encode(JSON.stringify(item));
    if (length > left && parts.at(-1)?.length !== 0) {
      parts.push([]);
      left = size;
    }
    parts.at(-1)?.push(item);
    left -= length;
  }
  return parts;
};

const textOf = ({ text }: Pick<Entry, 'text'>): string => text;

const list = ({ sessions, partSize }: AnswersFrom): Answered<'sessions.list'> => ({
  parts: inParts(sessions.rows(), partSize).map((rows) => ({ sessions: rows })),
});

// Of the box that is asked, or of the one the line is to.
const repos = (box = network.harbour): Answered<'box.repos'> => ({
  parts: [{ repos: [...madeUpRepos.on(box)] }],
});

// Everything in force that is not about a session, but for what notifications are signed with and
// sent to.
const values = ({ log, boxes, partSize }: AnswersFrom): Answered<'values.list'> => {
  const kinds = ['setting', 'box.info', 'account', 'account.state', 'account.using'] as const;
  const texts = kinds.flatMap((kind) => log.inForce(kind).map((one) => textOf(one)));
  return {
    parts: inParts(texts, partSize).map((entries, at) => ({
      entries,
      boxes: at === 0 ? boxes : [],
    })),
  };
};

const isMessage = ({ kind }: KnownEntry): boolean => kind === 'msg.user' || kind === 'msg.agent';

// Where the last `pageSize` messages begin. What stands before the first of them, such as how the
// session was opened, belongs to the page that reaches the start.
const pageStart = (entries: readonly KnownEntry[]): number => {
  const messages = entries.flatMap((one, at) => (isMessage(one) ? [at] : []));
  return messages.length <= pageSize ? 0 : (messages.at(-pageSize) ?? 0);
};

// The queue as it stands goes beside the entries, unless this is an older page. The two share the
// size of a part.
const withQueue = (
  entries: readonly string[],
  queue: readonly string[] | undefined,
  size: number,
): { entries: string[]; queue?: string[] }[] => {
  const all = [
    ...(queue ?? []).map((text) => ({ text, isQueue: true })),
    ...entries.map((text) => ({ text, isQueue: false })),
  ];
  return inParts(all, size).map((part) => {
    const waiting = part.filter(({ isQueue }) => isQueue).map(({ text }) => text);
    const rest = part.filter(({ isQueue }) => !isQueue).map(({ text }) => text);
    return queue === undefined ? { entries: rest } : { entries: rest, queue: waiting };
  });
};

const page = (
  { log, sessions, partSize, isBehind }: AnswersFrom,
  { session, seen: has, before, newer = false }: Requests['session.page']['params'],
): Answered<'session.page'> => {
  const seen = log.last();
  const held = isBehind ? {} : seen;
  if (Object.entries(has).some(([name, last]) => last > (held[name] ?? 0))) {
    return no('behind', 'this box holds less than you have seen');
  }
  if (!sessions.has(session)) return no('not_found', 'there is no such session');
  const all = log.ofSession(session);
  const end = before
    ? all.findIndex((one) => one.log === before.log && one.seq === before.seq)
    : all.length;
  if (end === -1) return no('not_found', 'there is no such entry');
  const wanted = newer ? all.filter((one) => one.seq > (has[one.log] ?? 0)) : all.slice(0, end);
  const start = pageStart(wanted);
  const texts = wanted.slice(start).map((one) => textOf(one));
  const logs = new Set(all.map((one) => one.log));
  const ofSession = Object.fromEntries(Object.entries(seen).filter(([name]) => logs.has(name)));
  const queue = before ? undefined : sessions.waiting(session).map((one) => textOf(one));
  return {
    parts: withQueue(texts, queue, partSize).map(({ entries, queue: part }) => ({
      entries,
      seen: ofSession,
      older: start > 0,
      // Left out as JSON leaves it out.
      queue: part,
    })),
  };
};

// All turns together. A price that was guessed is not known, nor is what a cut turn used.
const cost = (
  { log, sessions }: AnswersFrom,
  { session }: Requests['session.cost']['params'],
): Answered<'session.cost'> => {
  if (!sessions.has(session)) return no('not_found', 'there is no such session');
  const turns = log
    .ofSession(session)
    .flatMap((one) => (one.kind === 'turn.ended' ? [one.body.usage ?? undefined] : []));
  const usage = turns.flatMap((one) => one ?? []);
  const lines = usage.map((one) => ({
    name: one.name,
    price: one.guess === true ? undefined : (one.cost ?? undefined),
  }));
  const prices = lines.flatMap(({ price }) => (price === undefined ? [] : [price]));
  const unpriced = lines.filter(({ price }) => price === undefined).map(({ name }) => name);
  const dollars = prices.length === 0 ? null : prices.reduce((sum, price) => sum + price, 0);
  const more = turns.includes(undefined) ? { partial: true } : {};
  return { parts: [{ dollars, unpriced: [...new Set(unpriced)], ...more }] };
};

const search = (
  { log }: AnswersFrom,
  { text }: Requests['search']['params'],
): Answered<'search'> => {
  const wanted = text.toLowerCase();
  const hits = log.all().flatMap((one) => {
    if (one.kind !== 'msg.user' && one.kind !== 'msg.agent') return [];
    if (one.session === undefined || !one.body.text.toLowerCase().includes(wanted)) return [];
    return [{ session: one.session, place: { log: one.log, seq: one.seq }, text: one.body.text }];
  });
  return { parts: [{ hits: hits.slice(-pageSize) }] };
};

// The next piece, for as long as whoever asks has not got it all.
const detail = (
  long: LongTexts,
  { details, files }: { details: PretendDetails; files: PretendFiles },
  params: Requests['detail.get']['params'],
): Answered<'detail.get'> => {
  const { sort, id, from } = params;
  const piece =
    (sort === 'text' ? long.piece(id, from) : undefined) ??
    (sort === 'text' || sort === 'tools' ? details.piece(params) : undefined) ??
    (sort === 'attachment' ? files.piece(id, from) : undefined);
  return piece === undefined
    ? no('not_found', 'the pretend box does not have that')
    : { parts: [piece] };
};

const worktree = (
  { sessions }: AnswersFrom,
  { session }: Requests['worktree.look']['params'],
): Answered<'worktree.look'> =>
  sessions.has(session)
    ? { parts: [pretendWorktree(sessions, session)] }
    : no('not_found', 'there is no such session');

export const pretendAnswers: {
  list: typeof list;
  repos: typeof repos;
  values: typeof values;
  page: typeof page;
  cost: typeof cost;
  search: typeof search;
  detail: typeof detail;
  folders: typeof pretendFolders;
  worktree: typeof worktree;
} = { list, repos, values, page, cost, search, detail, folders: pretendFolders, worktree };
