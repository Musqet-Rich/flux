import type { Place } from './fields.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { SessionRow } from './session-row.ts';
import { sessionRow } from './session-row.ts';

// What a `req` frame can ask, and what comes back (2-messages-versions, 2.4). Entries and member
// records travel as the exact text they came in. The views of one box, `files.*`, `diff.*`,
// `box.*` and `terminal.*`, join with the slices that build them; the design does not say more
// than their names.

// Logs, and the highest number of each that is held.
type Held = Record<string, number>;

export interface Requests {
  // Both sides say what they hold.
  'log.have': { params: { logs: Held }; result: { logs: Held } };
  // Oldest first, from the one after `after`. Holes are in it like entries.
  'log.page': { params: { log: string; after: number }; result: { entries: string[] } };
  // Always whole, in parts.
  'sessions.list': { params: Record<string, unknown>; result: { sessions: SessionRow[] } };
  // The newest 50, the 50 before a place, or everything new since `seen`. The app sends what it
  // has seen, and a box that holds less answers `behind`.
  'session.page': {
    params: {
      session: string;
      seen: Held;
      before?: Place | undefined;
      newer?: boolean | undefined;
    };
    result: { entries: string[]; seen: Held; older: boolean };
  };
  search: {
    params: { text: string };
    result: { hits: { session: string; place: Place; text: string }[] };
  };
  // Goes on from byte `from` after a break. `data` is base64url.
  'detail.get': {
    params: { sort: 'tools' | 'text' | 'attachment' | 'pack'; id: string; from: number };
    result: { data: string; size: number };
  };
  // The box that accepts it adds who asked.
  'command.send': {
    params: {
      id: string;
      to: string;
      name: string;
      args: unknown;
      needs?: string[] | undefined;
      until: number;
    };
    result: Record<string, unknown>;
  };
  // Only the fields that change. `stamp` is that of the value the app saw, or `null` if it saw none.
  'value.set': {
    params: {
      kind: 'setting' | 'session.mark' | 'session.deleted' | 'account';
      session?: string | undefined;
      body: Record<string, unknown>;
      stamp: number | null;
    };
    result: { stamp: number };
  };
  // To a limited member, which may not ask. Every field is there only if there is something in it.
  give: {
    params: {
      // Commands, settings, accounts, deletions and marks that concern it.
      entries?: string[] | undefined;
      // Entries of its own that it has lost.
      own?: string[] | undefined;
      // The full boxes, and what was removed.
      members?: string[] | undefined;
      // This month's spending by other boxes, in dollars, for each account it holds.
      spent?: { account: string; dollars: number }[] | undefined;
      attachment?: { id: string; from: number; data: string; size: number } | undefined;
      // "That is everything", once per connection.
      complete?: boolean | undefined;
    };
    result: Record<string, unknown>;
  };
}

export type Method = keyof Requests;

const { isShape, isOneOf, isOptional, isEither, isList, isText, isString, isBoolean } = guards;
const { isRecord, isNumber } = guards;
const { isCount, isHeld, isPlace, isName, isTime } = fields;

const isNull = (value: unknown): value is null => value === null;
const isAnything = (value: unknown): value is unknown => value !== undefined;
const isTexts = isList(isString);
const isData = guards.isMatch(/^[\w-]*$/u);
const isLogs = isShape<{ logs: Held }>({ logs: isHeld });

type Half<H extends 'params' | 'result'> = { [M in Method]: Guard<Requests[M][H]> };

const params: Half<'params'> = {
  'log.have': isLogs,
  'log.page': isShape<Requests['log.page']['params']>({ log: ids.isLog, after: isCount }),
  'sessions.list': isRecord,
  'session.page': isShape<Requests['session.page']['params']>({
    session: ids.isSession,
    seen: isHeld,
    before: isOptional(isPlace),
    newer: isOptional(isBoolean),
  }),
  search: isShape<{ text: string }>({ text: isText(1000) }),
  'detail.get': isShape<Requests['detail.get']['params']>({
    sort: isOneOf(['tools', 'text', 'attachment', 'pack']),
    id: ids.isRandom,
    from: isCount,
  }),
  'command.send': isShape<Requests['command.send']['params']>({
    id: ids.isRandom,
    to: isEither(ids.isSession, ids.isMember),
    name: isName,
    args: isAnything,
    needs: isOptional(isList(isText(64))),
    until: isTime,
  }),
  'value.set': isShape<Requests['value.set']['params']>({
    kind: isOneOf(['setting', 'session.mark', 'session.deleted', 'account']),
    session: isOptional(ids.isSession),
    body: isRecord,
    stamp: isEither(isNull, isCount),
  }),
  give: isShape<Requests['give']['params']>({
    entries: isOptional(isTexts),
    own: isOptional(isTexts),
    members: isOptional(isTexts),
    spent: isOptional(
      isList(isShape<{ account: string; dollars: number }>({ account: isName, dollars: isNumber })),
    ),
    attachment: isOptional(
      isShape<{ id: string; from: number; data: string; size: number }>({
        id: ids.isRandom,
        from: isCount,
        data: isData,
        size: isCount,
      }),
    ),
    complete: isOptional(isBoolean),
  }),
};

const results: Half<'result'> = {
  'log.have': isLogs,
  'log.page': isShape<{ entries: string[] }>({ entries: isTexts }),
  'sessions.list': isShape<{ sessions: SessionRow[] }>({ sessions: isList(sessionRow) }),
  'session.page': isShape<Requests['session.page']['result']>({
    entries: isTexts,
    seen: isHeld,
    older: isBoolean,
  }),
  search: isShape<Requests['search']['result']>({
    hits: isList(
      isShape<{ session: string; place: Place; text: string }>({
        session: ids.isSession,
        place: isPlace,
        text: isString,
      }),
    ),
  }),
  'detail.get': isShape<Requests['detail.get']['result']>({ data: isData, size: isCount }),
  'command.send': isRecord,
  'value.set': isShape<{ stamp: number }>({ stamp: isCount }),
  give: isRecord,
};

// If not, the answer is `unsupported`.
const has = (method: string): method is Method => Object.hasOwn(params, method);

const isParams = <M extends Method>(method: M, value: unknown): value is Requests[M]['params'] =>
  params[method](value);

const isResult = <M extends Method>(method: M, value: unknown): value is Requests[M]['result'] =>
  results[method](value);

export const requests: {
  all: readonly string[];
  has: typeof has;
  isParams: typeof isParams;
  isResult: typeof isResult;
} = { all: Object.keys(params), has, isParams, isResult };
