import type {
  BoxPresence,
  Entry,
  FrameError,
  KnownEntry,
  Method,
  Place,
  Requests,
} from '@flux/protocol';

import type { LongTexts } from './long-texts.ts';
import { madeUpRepos } from './made-up-repos.ts';
import { network } from './network.ts';
import type { PretendDetails } from './pretend-details.ts';
import type { PretendFiles } from './pretend-files.ts';
import { pretendFolders } from './pretend-folders.ts';
import type { PretendLog } from './pretend-log.ts';
import { pretendSearch } from './pretend-search.ts';
import type { PretendSessions } from './pretend-sessions.ts';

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

// Only on one of its boxes, as mostly there are none.
const left = (box = network.harbour): Answered<'box.left'> => {
  const path = '/data/worktrees/00000000-0000-4000-8000-000000000001-1';
  return {
    parts: [{ folders: box === network.harbour ? [{ path, since: 1_700_000_000_000 }] : [] }],
  };
};

// Everything in force that is not about a session, but for what notifications are signed with and
// sent to.
const values = ({ log, boxes, partSize }: AnswersFrom): Answered<'values.list'> => {
  const kinds = [
    'setting',
    'box.info',
    'box.update',
    'account',
    'account.state',
    'account.using',
  ] as const;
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

// The queue as it stands goes beside the entries, unless this is an older page, and so does what the chat
// needs of other sessions. They share the size of a part.
const withMore = (
  entries: readonly string[],
  queue: readonly string[] | undefined,
  beside: readonly string[],
  size: number,
): Pick<Requests['session.page']['result'], 'entries' | 'queue' | 'beside'>[] => {
  const all = Object.entries({ queue: queue ?? [], beside, entries }).flatMap(([of, texts]) =>
    texts.map((text) => ({ text, of })),
  );
  return inParts(all, size).map((part) => {
    const textsOf = (wanted: string): string[] =>
      part.filter(({ of }) => of === wanted).map(({ text }) => text);
    return {
      entries: textsOf('entries'),
      // Left out as JSON leaves it out.
      queue: queue && textsOf('queue'),
      beside: textsOf('beside'),
    };
  });
};

const at = (entries: readonly KnownEntry[], { log, seq }: Place): number =>
  entries.findIndex((one) => one.log === log && one.seq === seq);

// The same, or further back where `until` is. The first message has all with it that stands before it.
const startBackTo = (entries: readonly KnownEntry[], until: Place | undefined): number => {
  const last = pageStart(entries);
  const back = until ? at(entries, until) : -1;
  if (back === -1 || back >= last) return last;
  return entries.slice(0, back).some((one) => isMessage(one)) ? back : 0;
};

const page = (
  { log, sessions, partSize, isBehind }: AnswersFrom,
  { session, seen: has, before, until, newer = false }: Requests['session.page']['params'],
): Answered<'session.page'> => {
  const seen = log.last();
  const held = isBehind ? {} : seen;
  if (Object.entries(has).some(([name, last]) => last > (held[name] ?? 0))) {
    return no('behind', 'this box holds less than you have seen');
  }
  if (!sessions.has(session)) return no('not_found', 'there is no such session');
  const all = log.ofSession(session);
  const end = before ? at(all, before) : all.length;
  if (end === -1) return no('not_found', 'there is no such entry');
  const wanted = newer ? all.filter((one) => one.seq > (has[one.log] ?? 0)) : all.slice(0, end);
  const start = newer ? pageStart(wanted) : startBackTo(wanted, until);
  const given = wanted.slice(start);
  const texts = given.map((one) => textOf(one));
  const beside = sessions.beside({
    session,
    entries: given,
    from: newer || start === 0 ? 0 : (given[0]?.stamp ?? 0),
    below: all[end]?.stamp ?? Number.MAX_SAFE_INTEGER,
    seen: newer ? has : {},
  });
  const logs = new Set(all.map((one) => one.log));
  const ofSession = Object.fromEntries(Object.entries(seen).filter(([name]) => logs.has(name)));
  const waiting = [...sessions.waiting(session), ...sessions.toKnow(session)];
  const queue = before ? undefined : waiting.map((one) => textOf(one));
  return {
    parts: withMore(texts, queue, beside, partSize).map((part) => ({
      entries: part.entries,
      queue: part.queue,
      beside: part.beside,
      seen: ofSession,
      older: start > 0,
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

export const pretendAnswers: {
  list: typeof list;
  repos: typeof repos;
  left: typeof left;
  values: typeof values;
  page: typeof page;
  cost: typeof cost;
  search: typeof pretendSearch;
  detail: typeof detail;
  folders: typeof pretendFolders;
} = {
  list,
  repos,
  left,
  values,
  page,
  cost,
  search: pretendSearch,
  detail,
  folders: pretendFolders,
};
