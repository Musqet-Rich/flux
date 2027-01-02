import type { BoxRequests } from './box-asks.ts';
import { boxAsks } from './box-asks.ts';
import type { BoxPresence } from './box-presence.ts';
import { boxPresence } from './box-presence.ts';
import type { CostRequests } from './cost-asks.ts';
import { costAsks } from './cost-asks.ts';
import type { ChangedFile, ChangedPiece } from './changed-files.ts';
import { changedFiles } from './changed-files.ts';
import type { Place, Repo } from './fields.ts';
import { fields } from './fields.ts';
import type { FolderAsked, FolderFile, SentRow } from './folder-files.ts';
import { folderFiles } from './folder-files.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { SearchHit } from './search-hit.ts';
import { searchHit } from './search-hit.ts';
import type { SessionRow } from './session-row.ts';
import { sessionRow } from './session-row.ts';

// What a `req` frame can ask, and what comes back (2-messages-versions, 2.4). Entries and member
// records travel as the exact text they came in. The other views of one box, `box.*`, join with the
// slices that build them; the design does not say more than their names.

// Logs, and the highest number of each that is held.
type Held = Record<string, number>;

// `month` is the calendar month in UTC, as `2026-12`. In any other it no longer counts.
export interface Spent {
  account: string;
  month: string;
  dollars: number;
}

export interface LeftFolder {
  path: string;
  since: number;
}

export interface BoxRepo {
  // What `session.open` takes.
  repo: Repo;
  // Its main checkout, also if it has a remote.
  folder: string;
  // The default one of the remote as this box last knew it, or of the repo itself if it has none.
  // Missing if not known. A new session asks the remote.
  branch?: string | null | undefined;
}

export interface Requests extends BoxRequests, CostRequests {
  // Both sides say what they hold.
  'log.have': { params: { logs: Held }; result: { logs: Held } };
  // Oldest first, from the one after `after`. Holes are in it like entries.
  'log.page': { params: { log: string; after: number }; result: { entries: string[] } };
  // Always whole, in parts. Asked on every new connection, and once a day on one that stays, as
  // nothing tells of a row that has left the list. Changed rows come by the topic `session`, and no
  // app works a row out from entries. One that came before the answer is older than the answer. A row
  // that makes no sense is left out by whoever reads it, and does not spoil the rest (`readResult`).
  'sessions.list': { params: Record<string, unknown>; result: { sessions: SessionRow[] } };
  // What is in force and not about a session: settings, accounts and how they stand, and what each
  // box is and can do. Each is the exact entry, so it has the stamp that `value.set` asks for. Then
  // new ones come by the topic `entries`, and changes in `boxes` by the topic of that name. One of
  // `boxes` that makes no sense is left out like a row of `sessions.list`.
  'values.list': {
    params: Record<string, unknown>;
    result: { entries: string[]; boxes: BoxPresence[] };
  };
  // The newest 50, the 50 before a place, or everything new since `seen`. The app sends what it
  // has seen, and a box that holds less answers `behind`. Without `before` it also opens the session
  // on this connection, from the moment the box gets it. An error opens nothing. The row of a session
  // that `sessions.list` leaves out, as it was settled long ago, comes after it by the topic `session`,
  // with `unlisted`.
  //
  // `until`: an entry further back that the app is after. The page then goes back to it at once, if
  // that is more than 50, but never over the size of a page, so the app looks whether it has it and
  // asks on. One that is not in the session changes nothing, and a box of an earlier 3.0 does not
  // know the field. With `newer` it means nothing.
  'session.page': {
    params: {
      session: string;
      seen: Held;
      before?: Place | undefined;
      until?: Place | undefined;
      newer?: boolean | undefined;
    };
    // `older`: there are more than these, either way. With `newer` there is then more than a page of
    // new ones, and the app drops the session and loads its end (1-log, 3.3).
    // `queue`: the exact `queue` entry in force of each message that waits or is held, in the order
    // they will run: steers first, then by the first entry each ever had. Changes come by the topic
    // of that name. Always there without `before`, empty or not, and left out with it. An answer
    // that lacks it without `before` is a bad one. The app has to see to that, as `isResult` is not
    // given the question. `entries` stays one unbroken stretch, whose first is where the page before
    // begins: a waiting message inside it is in both, and one outside it only in `queue`. In parts,
    // both lists go on where the last part stopped.
    // `beside`: exact entries that are not of this session, or not of this page, and that its chat needs:
    // the reports of other sessions that the wakes in it name, the `queue` entry of a message in it from
    // Flux or a session, if that is on the page before, and each `session.stop`, `session.continue` and
    // `queue.now` to this session from its stretch of time, with its results. They are in no order, one
    // may come again with another page, and none counts for `seen` or as the first entry. An app that is
    // connected gets the same by the topic `entries`: the reports once more, right before the wake.
    // A report that is not here any more is left out. It has room of its own, 512 KB, so it takes nothing
    // from `entries`. `besideCut`: that was not enough, and what is left out are the oldest, reports
    // before the rest. Missing from an older box.
    result: {
      entries: string[];
      seen: Held;
      older: boolean;
      queue?: string[] | undefined;
      beside?: string[] | undefined;
      besideCut?: boolean | undefined;
    };
  };
  // The app has closed the session, and gets no more `queue`, `stream` and `tool` of it on this
  // connection. It counts for a page that is still being answered too. One that is not open is fine.
  'session.leave': { params: { session: string }; result: Record<string, unknown> };
  // Titles, and what the operator and the agents said, the newest first. All words of `text` have to
  // be in it (`searchText`), and it is never anything but words. Sessions that were deleted are not in
  // it. It takes a moment, as `box.repos` does. If the same app asks again meanwhile, the question
  // before is refused as `overtaken`. A hit that makes no sense is left out like a row of
  // `sessions.list`.
  //
  // `unfinished`: some messages are not searched yet, as the box still reads them or its disk is
  // full, so there may be more later. `more`: there are more than these, so more words help.
  search: {
    params: { text: string };
    result: {
      hits: SearchHit[];
      unfinished?: boolean | undefined;
      more?: boolean | undefined;
    };
  };
  // The repos in the folder of this box that holds them, each once. `cut`: there may be more, as
  // looking took too long. It takes a moment, so the answers to later questions may come before it.
  // A repo that makes no sense is left out like a row of `sessions.list`. A box of 3.0 says
  // `unsupported`.
  'box.repos': {
    params: Record<string, unknown>;
    result: { repos: BoxRepo[]; cut?: boolean | undefined };
  };
  // The worktrees on this box that no session of it works in any more, and that Flux does not remove
  // by itself. `since`: when the session was deleted or went to another box, or else when something
  // was last put right into the folder or taken out of it. It takes a moment, as `box.repos` does.
  'box.left': { params: Record<string, unknown>; result: { folders: LeftFolder[] } };
  // What the session has changed in its folder, by path. Asked with `to`, as only the box that has the
  // session has the folder. It takes a moment, as `box.repos` does. A box that has it lists the
  // feature `changes`.
  //
  // `since`: all that is new since the session left this branch, such as `origin/main`, as the box
  // knew it last: committed or not. Nothing is fetched for it. Without `since` it is only what is not
  // committed. New files that git ignores are never in it. `cut`: there are more files.
  //
  // `filtered`: git keeps files of this repo through a filter, as Git LFS does. The box does not run
  // it, so such files may be listed though they are the same.
  //
  // `no_folder`, `no_repo`, `too_slow` and `failed` say why there is none, each with a sentence.
  'diff.list': {
    params: { session: string };
    result: {
      since?: string | undefined;
      files: ChangedFile[];
      cut?: boolean | undefined;
      filtered?: boolean | undefined;
    };
  };
  // The lines of one of them, and a few around each. `path` and `was` are as in the list. In parts
  // the pieces go on, and one that was split goes on in the next with the numbers that follow. No
  // piece at all: it is empty, binary, or only its name or its rights are another. `cut`: there is
  // more in it. `not_found`: it is not one of the changed files, or no longer.
  'diff.file': {
    params: { session: string; path: string; was?: string | undefined };
    result: { file: ChangedFile; pieces: ChangedPiece[]; cut?: boolean | undefined };
  };
  // What is in one folder of the session, folders first and then by name. Without `path` it is the
  // folder of the session itself. With `box` in place of `session` it is the one that this box shares
  // with all its sessions, which is the feature `shared-files`. Asked with `to`, as `diff.list` is. A box that has it lists the
  // feature `files`. Not in it, and not to be read either: what git ignores there, and `.git`.
  // `cut`: there are more. `not_found`: no such folder in that of the session, or no longer.
  'files.list': {
    params: FolderAsked & { path?: string | undefined };
    result: { files: FolderFile[]; cut?: boolean | undefined };
  };
  // The bytes of one file from `from` on, as base64url, and the size of the whole. One part per
  // question, as with `detail.get`. `version` is another one once the file was changed, and then the
  // app starts again from 0, or stays with what it has. `not_found`: it is no file in the folder of
  // the session, or no longer. `too_much`: it is larger than a box sends, which none is that is shared.
  'files.read': {
    params: FolderAsked & { path: string; from: number };
    result: { data: string; size: number; version: string };
  };
  // The files that the agent of a session has given the person, the newest first. Each is had by
  // `files.read` with its `box` and `path`, from the folder it is in. New ones come by the topic
  // `entries`. It is a part of the feature `files`.
  'files.sent': { params: { session: string }; result: { files: SentRow[] } };
  // Whether the worktree of a session may be removed now, before a person says yes to it
  // (4-session-life, 2.3). `why`: a sentence that says what stands in the way, or `null` if nothing
  // does. `ignored`: the first of the files that git ignores and that go too, a folder with a slash at
  // its end, and `count` is how many there are. It only looks, takes a moment like `box.repos`, and
  // promises nothing: the box looks again before it removes one. A session that this box does not
  // run is `not_found`. A box that says `unsupported` cannot remove one either.
  'worktree.look': {
    params: { session: string };
    result: { why?: string | null | undefined; ignored: string[]; count: number };
  };
  // The bytes from `from` on, as base64url, and the size of the whole. One part per question, never
  // with `more` in the frame: the app asks again from where it is until it has `size`, also after a
  // break. An answer with `more`, or with no data before `size` is reached, is a bad one.
  //
  // If `size` is not what it was, or `from` is past it, this is another thing than before, and the
  // app starts again from 0. A pack is never made anew under an id that was given out. What a box
  // does not have whole yet, or no longer, is `not_found`, and the app drops the parts it has.
  //
  // `given`, with the text of a tool call only: how many bytes of it, from the first on, are what went
  // in. If more follow, an empty line stands between, and the rest is what came out. An older box
  // leaves it out, and then nobody can tell the two apart.
  //
  // `turn`, with the text of a tool call only: the turn it belongs to. The agent or the model service
  // chooses the ids of calls, so another turn may have the same one, in this session or in another.
  // Without it the newest call with the id is meant, and so it is for an older box.
  'detail.get': {
    params: {
      sort: 'tools' | 'text' | 'attachment' | 'pack';
      id: string;
      from: number;
      turn?: string | undefined;
    };
    result: { data: string; size: number; given?: number | undefined };
  };
  // A file that comes with a message, before or after the message itself, to the box or session that
  // the message is for. `data` is what it has from byte `from` on, and `has` how much of it the box
  // holds by now: the app goes on from there, one part once the one before is answered. So a part
  // that comes twice does no harm, one that leaves a gap is not kept, and without `data` it only asks
  // how far it came, also after a break. Another `size` starts it again. One that is whole never
  // changes, as an agent may have read it: another size is a `bad_request` then.
  'attachment.put': {
    params: { id: string; from: number; data: string; size: number };
    result: { has: number };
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
  // Only the fields that change. `session` is there for the two kinds about one. `stamp` is that of the value the app saw, or `null` if it saw none.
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
      // Spending by other boxes, for each account it holds.
      spent?: Spent[] | undefined;
      attachment?: { id: string; from: number; data: string; size: number } | undefined;
      // "That is everything", once per connection.
      complete?: boolean | undefined;
    };
    result: Record<string, unknown>;
  };
}

export type Method = keyof Requests;

const { isShape, isOneOf, isOptional, isEither, isList, isText, isString, isBoolean, isMaybe } =
  guards;
const { isRecord, isNumber } = guards;
const { isCount, isHeld, isPlace, isName, isTime, isRepo, isFolder } = fields;

const isNull = (value: unknown): value is null => value === null;
const isAnything = (value: unknown): value is unknown => value !== undefined;
const isTexts = isList(isString);
const isData = guards.isMatch(/^[\w-]*$/u);
const isInFolder = isShape<{ path?: string | undefined }>({
  path: isOptional(changedFiles.isPath),
});
const isPartOfFile = isShape<{ path: string; from: number }>({
  path: changedFiles.isPath,
  from: isCount,
});
const isAttachmentPart = isShape<Requests['attachment.put']['params']>({
  id: ids.isRandom,
  from: isCount,
  data: isData,
  size: isCount,
});
const isLogs = isShape<{ logs: Held }>({ logs: isHeld });

const isBoxRepo = isShape<BoxRepo>({ repo: isRepo, folder: isFolder, branch: isMaybe(isName) });

const isLeftFolder = isShape<LeftFolder>({ path: isFolder, since: isTime });

const isMonth = guards.isMatch(/^\d{4}-(?:0[1-9]|1[0-2])$/u);

type Half<H extends 'params' | 'result'> = { [M in Method]: Guard<Requests[M][H]> };

type Change = Requests['value.set']['params'];

const isChangeShape = isShape<Change>({
  kind: isOneOf(['setting', 'session.mark', 'session.deleted', 'account']),
  session: isOptional(ids.isSession),
  body: isRecord,
  stamp: isEither(isNull, isCount),
});
// The kinds about a session name it and the others do not, or no box could read the entry.
const isChange: Guard<Change> = (value): value is Change =>
  isChangeShape(value) && value.kind.startsWith('session.') === (value.session !== undefined);

const params: Half<'params'> = {
  'log.have': isLogs,
  'log.page': isShape<Requests['log.page']['params']>({ log: ids.isLog, after: isCount }),
  'sessions.list': isRecord,
  'values.list': isRecord,
  'session.page': isShape<Requests['session.page']['params']>({
    session: ids.isSession,
    seen: isHeld,
    before: isOptional(isPlace),
    until: isOptional(isPlace),
    newer: isOptional(isBoolean),
  }),
  'session.leave': isShape<{ session: string }>({ session: ids.isSession }),
  search: isShape<{ text: string }>({ text: isText(1000) }),
  'box.repos': isRecord,
  'box.left': isRecord,
  'diff.list': isShape<Requests['diff.list']['params']>({ session: ids.isSession }),
  'diff.file': isShape<Requests['diff.file']['params']>({
    session: ids.isSession,
    path: changedFiles.isPath,
    was: isOptional(changedFiles.isPath),
  }),
  'files.list': (value): value is Requests['files.list']['params'] =>
    folderFiles.isAsked(value) && isInFolder(value),
  'files.read': (value): value is Requests['files.read']['params'] =>
    folderFiles.isAsked(value) && isPartOfFile(value),
  'files.sent': isShape<{ session: string }>({ session: ids.isSession }),
  'worktree.look': isShape<{ session: string }>({ session: ids.isSession }),
  'detail.get': isShape<Requests['detail.get']['params']>({
    sort: isOneOf(['tools', 'text', 'attachment', 'pack']),
    id: ids.isRandom,
    from: isCount,
    turn: isOptional(ids.isRandom),
  }),
  'attachment.put': isAttachmentPart,
  'command.send': isShape<Requests['command.send']['params']>({
    id: ids.isRandom,
    to: isEither(ids.isSession, ids.isMember),
    name: isName,
    args: isAnything,
    needs: isOptional(isList(isText(64))),
    until: isTime,
  }),
  'value.set': isChange,
  ...boxAsks.params,
  ...costAsks.params,
  give: isShape<Requests['give']['params']>({
    entries: isOptional(isTexts),
    own: isOptional(isTexts),
    members: isOptional(isTexts),
    spent: isOptional(
      isList(isShape<Spent>({ account: isName, month: isMonth, dollars: isNumber })),
    ),
    attachment: isOptional(isAttachmentPart),
    complete: isOptional(isBoolean),
  }),
};

const results: Half<'result'> = {
  'log.have': isLogs,
  'log.page': isShape<{ entries: string[] }>({ entries: isTexts }),
  'sessions.list': isShape<{ sessions: SessionRow[] }>({ sessions: isList(sessionRow) }),
  'values.list': isShape<Requests['values.list']['result']>({
    entries: isTexts,
    boxes: isList(boxPresence),
  }),
  'session.page': isShape<Requests['session.page']['result']>({
    entries: isTexts,
    seen: isHeld,
    older: isBoolean,
    queue: isOptional(isTexts),
    beside: isOptional(isTexts),
    besideCut: isOptional(isBoolean),
  }),
  'session.leave': isRecord,
  search: isShape<Requests['search']['result']>({
    hits: isList(searchHit),
    unfinished: isOptional(isBoolean),
    more: isOptional(isBoolean),
  }),
  'box.repos': isShape<Requests['box.repos']['result']>({
    repos: isList(isBoxRepo),
    cut: isOptional(isBoolean),
  }),
  'box.left': isShape<Requests['box.left']['result']>({ folders: isList(isLeftFolder) }),
  'diff.list': isShape<Requests['diff.list']['result']>({
    since: isOptional(isName),
    files: isList(changedFiles.isFile),
    cut: isOptional(isBoolean),
    filtered: isOptional(isBoolean),
  }),
  'diff.file': isShape<Requests['diff.file']['result']>({
    file: changedFiles.isFile,
    pieces: isList(changedFiles.isPiece),
    cut: isOptional(isBoolean),
  }),
  'files.list': isShape<Requests['files.list']['result']>({
    files: isList(folderFiles.isFile),
    cut: isOptional(isBoolean),
  }),
  'files.read': isShape<Requests['files.read']['result']>({
    data: isData,
    size: isCount,
    version: isName,
  }),
  'files.sent': isShape<{ files: SentRow[] }>({ files: isList(folderFiles.isSent) }),
  'worktree.look': isShape<Requests['worktree.look']['result']>({
    why: isMaybe(isString),
    ignored: isTexts,
    count: isCount,
  }),
  'detail.get': isShape<Requests['detail.get']['result']>({
    data: isData,
    size: isCount,
    given: isOptional(isCount),
  }),
  'attachment.put': isShape<{ has: number }>({ has: isCount }),
  'command.send': isRecord,
  'value.set': isShape<{ stamp: number }>({ stamp: isCount }),
  ...boxAsks.results,
  ...costAsks.results,
  give: isRecord,
};

// If not, the answer is `unsupported`.
const has = (method: string): method is Method => Object.hasOwn(params, method);

const isParams = <M extends Method>(method: M, value: unknown): value is Requests[M]['params'] =>
  params[method](value);

const isResult = <M extends Method>(method: M, value: unknown): value is Requests[M]['result'] =>
  results[method](value);

export interface ReadResult<M extends Method> {
  result: Requests[M]['result'];
  // The rows that were left out, as they made no sense.
  leftOut: readonly unknown[];
}

// The lists of rows in which a bad one is left out.
const rowsOf = new Map<Method, { field: string; isRow: (row: unknown) => boolean }>([
  ['sessions.list', { field: 'sessions', isRow: sessionRow }],
  ['values.list', { field: 'boxes', isRow: boxPresence }],
  ['box.repos', { field: 'repos', isRow: isBoxRepo }],
  ['box.left', { field: 'folders', isRow: isLeftFolder }],
  ['search', { field: 'hits', isRow: searchHit }],
  ['diff.list', { field: 'files', isRow: changedFiles.isFile }],
  ['files.list', { field: 'files', isRow: folderFiles.isFile }],
  ['files.sent', { field: 'files', isRow: folderFiles.isSent }],
]);

const withoutBadRows = (method: Method, value: unknown): { value: unknown; leftOut: unknown[] } => {
  const rows = rowsOf.get(method);
  if (rows === undefined || !isRecord(value)) return { value, leftOut: [] };
  const all = value[rows.field];
  if (!Array.isArray(all)) return { value, leftOut: [] };
  const good = all.filter((row) => rows.isRow(row));
  const leftOut = all.filter((row) => !rows.isRow(row));
  return { value: { ...value, [rows.field]: good }, leftOut };
};

// An answer as an app takes it: the same as `isResult`, but one bad row does not cost it the whole
// list of sessions, or all values because of one of `boxes`. Nothing if the answer makes no sense.
const readResult = <M extends Method>(method: M, value: unknown): ReadResult<M> | undefined => {
  const { value: result, leftOut } = withoutBadRows(method, value);
  return isResult(method, result) ? { result, leftOut } : undefined;
};

export const requests: {
  all: readonly string[];
  has: typeof has;
  isParams: typeof isParams;
  isResult: typeof isResult;
  readResult: typeof readResult;
} = { all: Object.keys(params), has, isParams, isResult, readResult };
