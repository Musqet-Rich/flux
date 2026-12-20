import type {
  AgentTools,
  ContextLevel,
  HarnessKind,
  SessionState,
  SessionSummary,
} from '@flux/protocol';
import { previewUrl, settings } from '@flux/protocol';
import { existsSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';

import { accountColumns } from './account/account-columns.ts';
import { attentionColumns } from './attention/attention-columns.ts';
import { contextLevel } from './context-level.ts';
import { DaemonError } from './daemon-error.ts';
import type { MeterColumns } from './session-meter-columns.ts';
import { sessionMeterColumns } from './session-meter-columns.ts';

// Session rows (architecture.md § Daemon, Sessions). Small and boring on purpose: the event log
// is the history, this is only what the daemon needs to reattach and what the list screen shows.

export interface SessionRecord extends SessionSummary {
  // Optional on the wire for older daemons; this one has always stored it, so it always sends it.
  createdAt: string;
  worktree: string;
  base: string;
  // The resolved Agent role (ADR 0023 § 2), persisted at create and compiled to an appended
  // system prompt on spawn. Daemon-internal, not on `SessionSummary`; absent when none was set.
  role?: string;
  // The resolved Agent tool policy (ADR 0023 § 4), persisted at create as JSON text and compiled
  // to Claude flags on spawn, so a restart re-spawns identically. Daemon-internal, not on the
  // wire summary; absent when the Agent set none (mode `all`).
  tools?: AgentTools;
  // `manager` (on the summary) is persisted at create, so the authorisation check
  // (create-control-handler.ts) is stable across a restart even if the Agent is later edited.
  // The manager session that opened this one with `flux_session_open` (ADR 0042 § 9), so a plain
  // manager may answer only the asks of sessions it opened. Daemon-internal, not on the wire
  // summary; absent when the operator opened it.
  opener?: string;
  agentSessionId: string | null;
  archived: boolean;
}

// A session's context columns (ADR 0042 § 20, create-context-tracker.ts). `tokens` is the size
// shown, a compaction's `postTokens` while the first reading after it is pending; `held` is the
// size before that compaction, which every rule reads meanwhile, and `level` stays its level.
// `window` is the model's, when known; `notified` is the highest level already acted on (routed,
// or raised silently), lowered only by the rules in § 20. `nudged` is the highest level a nudge
// sequence has acted on. The `context_pushed` column, the level the phone was told of, is no
// longer read or written: nothing about context is pushed (ADR 0060 § 1). `baseline` is the
// size after the last compaction (or a sequence's failed one), from which growth of 50k re-arms a
// column still at a level, once each (`rearm`), so a compaction landing near a threshold never
// leaves the session to grow unflagged.
export interface ContextState {
  tokens: number | null;
  held: number | null;
  level: ContextLevel;
  window: number | null;
  notified: ContextLevel;
  compactedAt: string | null;
  nudged: ContextLevel;
  baseline: number | null;
  rearm: { notified: boolean; nudged: boolean };
}

export interface NewSession {
  session: string;
  title: string;
  repo: string;
  worktree: string;
  branch: string;
  base: string;
  harness: HarnessKind;
  // Configured model and effort (ADR 0023 § 3); omitted when the box spawns on its defaults.
  // Both are later what a restart set (ADR 0032), the effort also what the operator set in-band
  // (ADR 0031).
  model?: string;
  effort?: string;
  // The resolved Agent role (ADR 0023 § 2); omitted when no Agent set one.
  role?: string;
  // The resolved Agent tool policy (ADR 0023 § 4); omitted when the Agent set none.
  tools?: AgentTools;
  // The resolved Agent `manager` flag (ADR 0025); omitted (never false) for an ordinary Agent.
  manager?: boolean;
  // The manager session opening this one with `flux_session_open` (ADR 0042 § 9); omitted when the
  // operator opens it. Written with the row, so a create that fails after the insert still leaves
  // the session answerable by its opener.
  opener?: string;
  // The manager tree (ADR 0042 § 1): the `chain` manager this one reports to, and whether it is a
  // `chain` manager itself, resolved at create like `manager`; each omitted when unset.
  parent?: string;
  chain?: boolean;
}

// The meter's columns (session-meter-columns.ts) are the store's too.
export interface SessionStore extends MeterColumns {
  create: (input: NewSession) => SessionRecord;
  get: (session: string) => SessionRecord;
  // Every session, archived ones included, each saying whether its worktree is still there.
  list: () => SessionSummary[];
  setState: (session: string, state: SessionState) => void;
  // Null forgets the id: the next spawn starts a fresh agent context (sessions.clear).
  setAgentSessionId: (session: string, id: string | null) => void;
  setTitle: (session: string, title: string) => void;
  // Where the supervisor last found HEAD, once it has moved off `branch`.
  setHead: (session: string, head: string) => void;
  // The configured model and effort for every later spawn: set at a restart (ADR 0032, null
  // clears one back to the box's default), the effort also in-band (ADR 0031).
  setModel: (session: string, model: string | null) => void;
  setEffort: (session: string, effort: string | null) => void;
  // `deleted: true` marks it so as well (its worktree removed); only an unarchive clears that.
  setArchived: (session: string, archived: boolean, deleted?: boolean) => void;
  // A session's place in the manager tree (ADR 0042 §§ 1, 15): its parent cleared (Unassigned) and
  // its `chain` flag dropped, as an unarchive that would break the tree rules needs, or both set by
  // the operator's tree calls (tree/set-parent.ts, tree/set-chain.ts) once the rules pass. `was`
  // is the archived manager that had no room for it (§ 15's "was under X"), cleared by a parent.
  clearParent: (session: string, was?: string) => void;
  clearChain: (session: string) => void;
  setParent: (session: string, parent: string) => void;
  setChain: (session: string) => void;
  // The session meter, read by the supervisor at each write; leaves `updated_at` alone, since a
  // toggle is not activity the list should sort by.
  setMeter: (session: string, on: boolean) => void;
  // The Preview tab's URL (ADR 0044), null clearing it; stamps `updated_at` as a rename does. An
  // address the device's browser will load, never the box, so anything but an http(s) one that
  // `previewUrl.is` takes (a `javascript:` URL, say) is `bad_params` before it reaches a device.
  setPreview: (session: string, url: string | null) => void;
  // The context columns, read and written whole; writing them leaves `updated_at` alone, since a
  // reading on every model call is not activity the list should sort by.
  context: (session: string) => ContextState;
  setContext: (session: string, state: ContextState) => void;
}

export interface SessionStoreOptions {
  db: DatabaseSync;
  lastSeq: (session: string) => number;
  now?: () => Date;
  // Whether a worktree path is still on disk; the default asks the filesystem.
  worktreeExists?: (path: string) => boolean;
  // Whether the tree rows' data is on (ADR 0042 § 17, attention/): the chain gate, open and
  // connected. Off by default, so the attention columns never reach a summary.
  attentionLive?: () => boolean;
}

// The `agent` column predates ADR 0023 and stores the harness value (`claude`/`pi`); the value
// does not migrate, so the column keeps its name while the field is `harness`.
const harnessOf = (value: unknown): HarnessKind =>
  value === 'pi' ? 'pi' : value === 'opencode' ? 'opencode' : 'claude';

const stringOrUndefined = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

// exactOptionalPropertyTypes: omit `model`/`effort` when unset, never set them to `undefined`.
const optionals = (model: string | undefined, effort: string | undefined) => ({
  ...(model === undefined ? {} : { model }),
  ...(effort === undefined ? {} : { effort }),
});

// Null until the supervisor has seen HEAD move off the created branch (protocol.md § 7).
const headField = (value: unknown): { head?: string } => {
  const head = stringOrUndefined(value);
  return head === undefined ? {} : { head };
};

// The tool policy is stored as JSON text; a row from before this shipped, or any value that no
// longer parses to a valid policy, reads back as none (mode `all`) rather than failing the read.
const toolsField = (value: unknown): { tools?: AgentTools } => {
  if (typeof value !== 'string' || value.length === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return {};
  }
  return settings.isTools(parsed) ? { tools: parsed } : {};
};

const stateOf = (value: unknown): SessionState => {
  switch (value) {
    case 'running':
    case 'waiting_user':
    case 'ended':
      return value;
    default:
      return 'idle';
  }
};

const columns =
  'session, title, repo, worktree, branch, base, agent, model, effort, role, tools, manager, agent_session_id, state, archived, created_at, updated_at, opener, parent, chain';
const contextColumns =
  'context_tokens, context_held, context_level, context_window, context_notified, compacted_at, context_nudged, compacted_tokens, context_rearm';
// `head` and the context columns are never inserted: a session starts on its branch with no
// reading, and each is set as it becomes known.
const readColumns = `${columns}, head, down, meter, preview_url, was_under, deleted, ${contextColumns}, ${attentionColumns.read}, ${accountColumns.read}`;

const intOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const levelOf = (value: unknown): ContextLevel => (contextLevel.isLevel(value) ? value : 'ok');

// The two re-arms as bits: 1 for `notified`, 2 for `nudged`.
const rearmOf = (value: unknown): ContextState['rearm'] => {
  const bits = typeof value === 'number' ? value : 0;
  return { notified: (bits & 1) === 1, nudged: (bits & 2) === 2 };
};

const rearmBits = (rearm: ContextState['rearm']): number =>
  (rearm.notified ? 1 : 0) + (rearm.nudged ? 2 : 0);

const contextOf = (row: Record<string, unknown>): ContextState => ({
  tokens: intOrNull(row['context_tokens']),
  held: intOrNull(row['context_held']),
  level: levelOf(row['context_level']),
  window: intOrNull(row['context_window']),
  notified: levelOf(row['context_notified']),
  compactedAt: stringOrUndefined(row['compacted_at']) ?? null,
  nudged: levelOf(row['context_nudged']),
  baseline: intOrNull(row['compacted_tokens']),
  rearm: rearmOf(row['context_rearm']),
});

// The summary's view of the columns: a size and its level only once there is a reading.
const contextFields = (
  row: Record<string, unknown>,
): Pick<SessionSummary, 'contextTokens' | 'contextLevel' | 'compactedAt'> => {
  const c = contextOf(row);
  return {
    ...(c.tokens === null ? {} : { contextTokens: c.tokens, contextLevel: c.level }),
    ...(c.compactedAt === null ? {} : { compactedAt: c.compactedAt }),
  };
};

// The insert's bound values in column order; optional fields become NULL when unset. The tool
// policy is serialised to JSON text.
const insertParams = (i: NewSession, ts: string): (string | number | null)[] => [
  i.session,
  i.title,
  i.repo,
  i.worktree,
  i.branch,
  i.base,
  i.harness,
  i.model ?? null,
  i.effort ?? null,
  i.role ?? null,
  i.tools === undefined ? null : JSON.stringify(i.tools),
  i.manager === true ? 1 : null,
  ts,
  ts,
  i.opener ?? null,
  i.parent ?? null,
  i.chain === true ? 1 : null,
];

// The tree columns (ADR 0042 § 1), the meter flag and the Preview URL (ADR 0044), each only when
// set, so a session outside the tree with neither reads and lists exactly as it did before them.
const treeFields = (
  row: Record<string, unknown>,
): Pick<SessionSummary, 'parent' | 'chain' | 'down' | 'meter' | 'previewUrl' | 'wasUnder'> => {
  const parent = stringOrUndefined(row['parent']);
  const preview = stringOrUndefined(row['preview_url']);
  const was = stringOrUndefined(row['was_under']);
  return {
    ...(parent === undefined ? {} : { parent }),
    ...(was === undefined ? {} : { wasUnder: was }),
    ...(row['chain'] === 1 ? { chain: true } : {}),
    ...(row['down'] === 1 ? { down: true } : {}),
    ...(row['meter'] === 1 ? { meter: true } : {}),
    ...(preview === undefined ? {} : { previewUrl: preview }),
  };
};

const toRecord = (row: Record<string, unknown>, lastSeq: number, live: boolean): SessionRecord => ({
  session: String(row['session']),
  title: String(row['title']),
  repo: String(row['repo']),
  worktree: String(row['worktree']),
  branch: String(row['branch']),
  ...headField(row['head']),
  base: String(row['base']),
  harness: harnessOf(row['agent']),
  ...optionals(stringOrUndefined(row['model']), stringOrUndefined(row['effort'])),
  ...(stringOrUndefined(row['role']) === undefined ? {} : { role: String(row['role']) }),
  ...toolsField(row['tools']),
  ...(row['manager'] === 1 ? { manager: true } : {}),
  ...(stringOrUndefined(row['opener']) === undefined ? {} : { opener: String(row['opener']) }),
  agentSessionId: typeof row['agent_session_id'] === 'string' ? row['agent_session_id'] : null,
  state: stateOf(row['state']),
  archived: row['archived'] === 1,
  ...(row['deleted'] === 1 ? { deleted: true } : {}),
  lastSeq,
  createdAt: String(row['created_at']),
  updatedAt: String(row['updated_at']),
  ...contextFields(row),
  ...treeFields(row),
  ...(live ? attentionColumns.fields(row, stateOf(row['state'])) : {}),
  ...accountColumns.fields(row),
});

const toSummary = (record: SessionRecord, worktreeExists: boolean): SessionSummary => ({
  session: record.session,
  title: record.title,
  repo: record.repo,
  branch: record.branch,
  ...headField(record.head),
  worktree: record.worktree,
  harness: record.harness,
  ...optionals(record.model, record.effort),
  state: record.state,
  lastSeq: record.lastSeq,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
  archived: record.archived,
  worktreeExists,
  ...(record.deleted === true ? { deleted: true } : {}),
  ...(record.contextTokens === undefined ? {} : { contextTokens: record.contextTokens }),
  ...(record.contextLevel === undefined ? {} : { contextLevel: record.contextLevel }),
  ...(record.compactedAt === undefined ? {} : { compactedAt: record.compactedAt }),
  ...(record.manager === true ? { manager: true } : {}),
  ...(record.parent === undefined ? {} : { parent: record.parent }),
  ...(record.wasUnder === undefined ? {} : { wasUnder: record.wasUnder }),
  ...(record.chain === true ? { chain: true } : {}),
  ...(record.down === true ? { down: true } : {}),
  ...(record.meter === true ? { meter: true } : {}),
  ...(record.previewUrl === undefined ? {} : { previewUrl: record.previewUrl }),
  ...attentionColumns.copy(record),
  ...accountColumns.copy(record),
});

const prepareStatements = (db: DatabaseSync) => {
  const update = (column: string) =>
    db.prepare(`UPDATE sessions SET ${column} = ?, updated_at = ? WHERE session = ?`);
  return {
    insert: db.prepare(
      `INSERT INTO sessions (${columns}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'idle', 0, ?, ?, ?, ?, ?)`,
    ),
    select: db.prepare(`SELECT ${readColumns} FROM sessions WHERE session = ?`),
    selectAll: db.prepare(`SELECT ${readColumns} FROM sessions ORDER BY updated_at DESC`),
    state: update('state'),
    agentSessionId: update('agent_session_id'),
    title: update('title'),
    head: update('head'),
    model: update('model'),
    effort: update('effort'),
    archived: update('archived'),
    deleted: update('deleted'),
    parent: db.prepare(
      'UPDATE sessions SET parent = ?, was_under = NULL, updated_at = ? WHERE session = ?',
    ),
    unassigned: db.prepare(
      'UPDATE sessions SET parent = NULL, was_under = ?, updated_at = ? WHERE session = ?',
    ),
    chain: update('chain'),
    // § 11: a breaker goes with the `chain` it was tripped under, and with an archive.
    breakerOff: db.prepare('UPDATE sessions SET breaker = NULL WHERE session = ?'),
    previewUrl: update('preview_url'),
    meter: db.prepare('UPDATE sessions SET meter = ? WHERE session = ?'),
    context: db.prepare(
      `UPDATE sessions SET ${contextColumns
        .split(', ')
        .map((c) => `${c} = ?`)
        .join(', ')} WHERE session = ?`,
    ),
  };
};

type Statements = ReturnType<typeof prepareStatements>;

// One column of one row updated, with the timestamp; a missing row is `not_found`.
const setter =
  (now: () => Date) =>
  (statement: Statements['state'], session: string, value: string | number | null): void => {
    const changed = statement.run(value, now().toISOString(), session).changes;
    if (changed === 0) throw new DaemonError('not_found', `no session ${session}`);
  };

// A Preview URL as `setPreview` takes it (SessionStore): null, or one `previewUrl.is` accepts.
const checkedPreview = (url: string | null): string | null => {
  if (url === null || previewUrl.is(url)) return url;
  const limit = String(previewUrl.maxLength);
  throw new DaemonError('bad_params', `not an http or https URL of at most ${limit} characters`);
};

// What `setters` makes: every setter but the meter's and the context's, written on their own.
type ColumnSetters = Omit<
  SessionStore,
  | 'create'
  | 'get'
  | 'list'
  | 'context'
  | 'setContext'
  | 'meterSpan'
  | 'addMeterTokens'
  | 'startMeterSpan'
>;

// One column each, in the row of the session named.
const setters = (st: Statements, set: ReturnType<typeof setter>): ColumnSetters => ({
  setState: (session, state) => {
    set(st.state, session, state);
  },
  setAgentSessionId: (session, id) => {
    set(st.agentSessionId, session, id);
  },
  setTitle: (session, title) => {
    set(st.title, session, title);
  },
  setHead: (session, head) => {
    set(st.head, session, head);
  },
  setModel: (session, model) => {
    set(st.model, session, model);
  },
  setEffort: (session, effort) => {
    set(st.effort, session, effort);
  },
  setArchived: (session, archived, deleted) => {
    set(st.archived, session, archived ? 1 : 0);
    if (!archived || deleted === true) set(st.deleted, session, archived ? 1 : null);
    st.breakerOff.run(session);
  },
  clearParent: (session, was) => {
    set(st.unassigned, session, was ?? null);
  },
  clearChain: (session) => {
    set(st.chain, session, null);
    st.breakerOff.run(session);
  },
  setParent: (session, parent) => {
    set(st.parent, session, parent);
  },
  setChain: (session) => {
    set(st.chain, session, 1);
  },
  setMeter: (session, on) => {
    const changed = st.meter.run(on ? 1 : null, session).changes;
    if (changed === 0) throw new DaemonError('not_found', `no session ${session}`);
  },
  setPreview: (session, url) => {
    set(st.previewUrl, session, checkedPreview(url));
  },
});

// The context columns' bound values, in `contextColumns` order.
const contextValues = (c: ContextState): (string | number | null)[] => [
  c.tokens,
  c.held,
  c.level,
  c.window,
  c.notified,
  c.compactedAt,
  c.nudged,
  c.baseline,
  rearmBits(c.rearm),
];

export const createSessionStore = (options: SessionStoreOptions): SessionStore => {
  const { db, lastSeq } = options;
  const now = options.now ?? ((): Date => new Date());
  const worktreeExists = options.worktreeExists ?? existsSync;
  const st = prepareStatements(db);
  const set = setter(now);
  const record = (row: Record<string, unknown>): SessionRecord =>
    toRecord(row, lastSeq(String(row['session'])), options.attentionLive?.() === true);

  const get = (session: string): SessionRecord => {
    const row = st.select.get(session);
    if (row === undefined) throw new DaemonError('not_found', `no session ${session}`);
    return record(row);
  };

  const create = (input: NewSession): SessionRecord => {
    st.insert.run(...insertParams(input, now().toISOString()));
    return get(input.session);
  };

  const summary = (row: Record<string, unknown>): SessionSummary => {
    const r = record(row);
    return toSummary(r, worktreeExists(r.worktree));
  };

  const context = (session: string): ContextState => {
    const row = st.select.get(session);
    if (row === undefined) throw new DaemonError('not_found', `no session ${session}`);
    return contextOf(row);
  };

  return {
    create,
    get,
    list: () => st.selectAll.all().map((row) => summary(row)),
    ...setters(st, set),
    context,
    setContext: (session, c) => {
      const changed = st.context.run(...contextValues(c), session).changes;
      if (changed === 0) throw new DaemonError('not_found', `no session ${session}`);
    },
    ...sessionMeterColumns(db, now),
  };
};
