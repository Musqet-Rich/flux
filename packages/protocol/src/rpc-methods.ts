import type { SummaryExtras } from './summary-extras.ts';
import { attachment } from './attachment.ts';
import type { CodeRef, HarnessKind, SessionState, TokenUsage } from './event-payloads.ts';
import type { FluxEvent } from './flux-event.ts';
import { guards } from './guards.ts';
import type { HelloFlags } from './hello-flags.ts';
import { isCodeRef } from './is-code-ref.ts';
import type { Settings, SettingsPatch } from './settings.ts';
import { settings } from './settings.ts';
import { skillName } from './skill-name.ts';
import type { TreeMethods } from './tree-methods.ts';
import { treeMethods } from './tree-methods.ts';

// RPC methods (protocol.md § 7): params are validated on the box with the guards below; results
// are validated on the device with `rpc-results.ts`.

// The tree rows' data (ADR 0042 § 17) and the Claude `account` and `usage`: summary-extras.ts.
export interface SessionSummary extends SummaryExtras {
  session: string;
  title: string;
  repo: string;
  // The branch the session was created on, the one archive can delete.
  branch: string;
  // Where the worktree's HEAD is once the box has seen it move off `branch` (`session.head`),
  // a detached HEAD as its short sha; absent until then, and from daemons before this shipped.
  head?: string;
  // The worktree's absolute path on the box; absent from daemons before this shipped.
  worktree?: string;
  harness: HarnessKind;
  // The configured model and effort the session spawns with: set at create (ADR 0023 § 3), by
  // a restart since (ADR 0032) or, the effort, in-band (ADR 0031); distinct from the running
  // ones, the log's latest `agent.spec` (ADR 0028). Absent when the box spawns on its defaults.
  model?: string;
  effort?: string;
  state: SessionState;
  lastSeq: number;
  // Absent from a daemon built before it was sent (2026-08-29); the device then orders by id.
  createdAt?: string;
  updatedAt: string;
  // Both absent from a daemon built before 2026-08-29, which listed live sessions only: read
  // as not archived, worktree present.
  archived?: boolean;
  // False once the worktree is gone from the box (removed on archive, or by hand); such a
  // session cannot be reopened.
  worktreeExists?: boolean;
  // Context size (ADR 0042 § 20): the prompt size of the session's last main-agent model call,
  // its level against the box's thresholds (a `ContextLevel` today, loose so a later value never
  // fails a cached guard), and when it last compacted successfully. All absent from daemons
  // before this shipped; the size and level are absent until the box has a reading (opencode
  // never gives one), and `compactedAt` until a compaction succeeds.
  contextTokens?: number;
  contextLevel?: string;
  compactedAt?: string;
  // The manager tree (ADR 0042 § 1), each absent unless set, which is always so before the box
  // can set `chain`: `parent` is the `chain` manager this session reports to, `chain` marks a
  // `chain` manager, and `down` one whose agent cannot run (§ 10).
  parent?: string;
  chain?: boolean;
  down?: boolean;
  // The session meter is on: each write the agent is sent ends with a one-line reading of its
  // context size, and the time and tokens since its last compaction or `/clear` (agent-bound
  // only, never in the log). Absent (never false) when off, which is the default and every
  // session on a daemon before it shipped.
  meter?: boolean;
  // The address the session's Preview tab frames (`sessions.setPreview`, ADR 0044), the
  // operator's own tunnel; absent when unset, and from daemons before it shipped.
  previewUrl?: string;
}

export interface FileStatus {
  path: string;
  status: 'A' | 'M' | 'D' | 'R' | '?';
  from?: string;
}

export interface Commit {
  sha: string;
  subject: string;
  author: string;
  ts: string;
}

export interface Repo {
  path: string;
  name: string;
  branches: string[];
}

export interface DirEntry {
  name: string;
  kind: 'file' | 'dir';
}

// A file as `git.show` and `fs.read` return it. `hash` is the sha256 hex of the whole file's
// bytes, which `fs.write` takes as `ifMatch`; `truncated` says the content is only the first
// 1 MiB, so it must not be written back. Both are additive (protocol.md § 8).
export interface FileContent {
  content: string;
  binary: boolean;
  hash?: string;
  truncated?: boolean;
}

// A box-side skill (ADR 0015, § skills): `name` is the skill's directory under the flux user's
// `~/.claude/skills`, `body` the contents of that directory's `SKILL.md`. The daemon reads and
// writes only these files; it is not an execution surface. `name` is a safe single path segment
// (skill-name.ts), enforced on `skills.write`/`skills.delete`.
export interface Skill {
  name: string;
  body: string;
}

// A paired device as the box lists it; `current` marks the caller's own device.
export interface Device {
  deviceId: string;
  name?: string;
  pairedAt: string;
  lastSeenAt?: string;
  current: boolean;
}

export interface RpcMethods extends TreeMethods {
  hello: {
    params: { protocol: number };
    result: HelloFlags & { protocol: number; daemon: string; sessions: SessionSummary[] };
  };
  'events.sync': {
    params: { session: string; since: number };
    result: { events: FluxEvent[]; complete: boolean };
  };
  'sessions.list': { params: Record<string, never>; result: SessionSummary[] };
  'sessions.cost': {
    params: { session: string };
    result: { costUsd: number; usage: TokenUsage; turns: number };
  };
  'sessions.create': {
    params: {
      repo: string;
      branch: string;
      base?: string;
      harness: HarnessKind;
      title?: string;
      // The name of a saved Agent (ADR 0023 § 2) whose model/effort/role seed this session;
      // `bad_params` when no saved Agent has that name. Omitted for the bare harness.
      agent?: string;
      // Configured model and effort (ADR 0023 § 3), loose free-text strings the box compiles to
      // harness flags; omitted to spawn on the box defaults. Inline values override the Agent's.
      model?: string;
      effort?: string;
      // The live `chain` manager it reports to (ADR 0042 § 1); an older daemon ignores it.
      parent?: string;
    };
    result: SessionSummary;
  };
  // Opens a daemon-managed Help session (ADR 0008): the daemon creates a read-only session on its
  // own throwaway help repo under the data dir (never a repo under `reposDir`) and delivers
  // `question` as the first user turn. `question` is a non-empty string, trimmed and blank-checked
  // on the box (`bad_params`). The result is a `SessionSummary`, exactly like `sessions.create`.
  'sessions.createHelp': {
    params: { question: string };
    result: SessionSummary;
  };
  // Closes the agent and hides the session. `removeWorktree` also removes the worktree, refused
  // as `dirty` while it holds uncommitted files or unpushed commits unless `discard`;
  // `deleteBranch` (with `removeWorktree` only) then deletes the branch.
  'sessions.archive': {
    params: {
      session: string;
      removeWorktree?: boolean;
      deleteBranch?: boolean;
      discard?: boolean;
    };
    result: Record<string, never>;
  };
  // Shows an archived session again; `not_found` when its worktree is gone.
  'sessions.unarchive': { params: { session: string }; result: Record<string, never> };
  // Drops the agent's context, keeps the worktree and the log: the next send starts fresh.
  'sessions.clear': { params: { session: string }; result: Record<string, never> };
  // Settles the agent's open asks as aborted and closes it; the next `agent.send` respawns it,
  // resuming its context. `model`/`effort` (ADR 0032) replace the session's configured ones for
  // that and every later spawn: a string sets one, `null` clears it back to the box's default,
  // absent keeps it. The same loose free-text as `sessions.create`, trimmed, `bad_params` on a
  // blank one.
  'sessions.restart': {
    params: { session: string; model?: string | null; effort?: string | null };
    result: Record<string, never>;
  };
  // Gives the session a new title, logged as `session.renamed`; `bad_params` on a blank one.
  'sessions.rename': { params: { session: string; title: string }; result: Record<string, never> };
  // Turns the session meter on or off (`SessionSummary.meter`), from the next write on. Nothing
  // is logged; `not_found` for an unknown session.
  'sessions.setMeter': { params: { session: string; on: boolean }; result: Record<string, never> };
  // Sets the URL the session's Preview tab frames (ADR 0044), or clears it with `null`; logged as
  // `session.preview`. The box checks the URL with `previewUrl.is`, as it checks a title's length
  // on a rename: `bad_params` for one it refuses, or for an archived session.
  'sessions.setPreview': {
    params: { session: string; url: string | null };
    result: Record<string, never>;
  };
  // `attachments` are ids from `attach.end`, each complete and belonging to the session. A `text`
  // that is `/clear` alone is `sessions.clear` (ADR 0034): no `msg.user`, `seq` the marker's,
  // `commentIds` left pending, and `bad_params` with a `replyTo` or `attachments`. `draftOf` is
  // the `seq` of a dropped held write this resends (ADR 0042 § 20), copied onto the `msg.user`; an
  // older daemon ignores it.
  'agent.send': {
    params: {
      session: string;
      text: string;
      commentIds?: string[];
      replyTo?: number;
      attachments?: string[];
      draftOf?: number;
    };
    result: { seq: number };
  };
  'agent.answer': {
    params: { session: string; askId: string; answer: string };
    result: Record<string, never>;
  };
  'agent.interrupt': { params: { session: string }; result: Record<string, never> };
  'comments.add': {
    params: { session: string; ref: CodeRef; text: string };
    result: { commentId: string };
  };
  'comments.remove': {
    params: { session: string; commentId: string };
    result: Record<string, never>;
  };
  'git.status': { params: { session: string }; result: { files: FileStatus[] } };
  'git.diff': {
    params: { session: string; path?: string; from?: string; to?: string };
    result: { diff: string };
  };
  'git.show': {
    params: { session: string; path: string; rev: string };
    result: FileContent;
  };
  'git.log': { params: { session: string; limit?: number }; result: { commits: Commit[] } };
  // Stages `paths` (or every change, untracked included, when omitted) and commits.
  'git.commit': {
    params: { session: string; message: string; paths?: string[] };
    result: { sha: string };
  };
  // Never forces. The first push of a branch sets its upstream; `setUpstream` forces that.
  'git.push': {
    params: { session: string; setUpstream?: boolean };
    result: { remote: string; branch: string };
  };
  // `gh pr create` in the worktree; an existing PR for the branch is returned instead.
  'git.pr': {
    params: { session: string; title: string; body?: string; base?: string; draft?: boolean };
    result: { url: string };
  };
  'fs.read': {
    params: { session: string; path: string };
    result: FileContent;
  };
  'fs.write': {
    params: { session: string; path: string; content: string; ifMatch?: string };
    result: { hash: string };
  };
  'fs.list': { params: { session: string; path: string }; result: { entries: DirEntry[] } };
  'repos.list': { params: Record<string, never>; result: { repos: Repo[] } };
  'pair.request': { params: { devPub: string; proof: string }; result: { deviceId: string } };
  'push.subscribe': { params: { subscription: unknown }; result: Record<string, never> };
  'presence.set': { params: { session: string | null }; result: Record<string, never> };
  'devices.list': { params: Record<string, never>; result: Device[] };
  'devices.remove': { params: { deviceId: string }; result: Record<string, never> };
  'settings.get': { params: Record<string, never>; result: Settings };
  'settings.set': { params: SettingsPatch; result: Settings };
  // Box-side skills under the flux user's `~/.claude/skills` (§ skills). `list` reads every
  // `<name>/SKILL.md`; `write` creates or overwrites one, making the `<name>/` dir as needed;
  // `delete` removes the skill. `name` is a safe single path segment (skill-name.ts) — anything
  // that could escape the skills dir is `bad_params`. A daemon built before these shipped answers
  // `not_found`, which the device treats as "no skills" and degrades (no editor, no autocomplete).
  'skills.list': { params: Record<string, never>; result: { skills: Skill[] } };
  'skills.write': { params: { name: string; body: string }; result: Record<string, never> };
  'skills.delete': { params: { name: string }; result: Record<string, never> };
  // Installs the named release and restarts (ADR 0022): the daemon fetches that GitHub release,
  // verifies its signature, atomically swaps its files and exits for the supervisor to restart.
  // Returns `{}` at once; progress and failure arrive as the `update.progress` / `update.failed`
  // ephemerals, and success has no event (the channel drops and the device reads the new
  // `hello.version` on reconnect). Refused with `unsupported` for a target that is not valid
  // semver, not newer than the running build, below the 1.0.0 floor, or on a daemon run from
  // source. One update runs at a time (ADR 0048): while it is under way a call for another
  // version is refused with `conflict`, and one for the same version changes nothing unless it
  // says `now: true`, which ends (or skips) its wait for busy sessions before the swap. `now: true`
  // with no update running starts one that does not wait.
  'daemon.update': { params: { version: string; now?: boolean }; result: Record<string, never> };
  // Update discovery + a verify-only dry-run (ADR 0021/0022): the daemon asks GitHub for the
  // newest published release, and, when that release is one it could install, fetches and
  // verifies it WITHOUT applying. `current` is the running build; `latest` is the newest
  // published version or null (offline, no release, API error); `available` is whether a newer,
  // floor-satisfying release could be installed (false on a source build, below-floor,
  // up-to-date, or `latest===null`); `verified` is the dry-run result of that available release,
  // or null when none ran; `reason` (non-empty when set) names the not-available or not-verified
  // cause. The PWA never enables the Update button unless `available && verified`, and treats a
  // `not_found`/`unsupported` reply (an older daemon that lacks this method) as "cannot check".
  'daemon.checkUpdate': {
    params: Record<string, never>;
    result: {
      current: string;
      latest: string | null;
      available: boolean;
      verified: boolean | null;
      reason?: string;
    };
  };
  // File attachments, chunked over the channel (ADR 0020): begin, sequential chunks of at most
  // `attachment.limits.chunkBytes` raw bytes as base64, then end with the sha256 hex of the
  // whole file. `too_large` past the per-file cap; an out-of-order or duplicate chunk and a
  // hash mismatch are `bad_params`, the latter also deleting the partial file.
  'attach.begin': {
    params: { session: string; name: string; mime: string; size: number };
    result: { attachmentId: string };
  };
  'attach.chunk': {
    params: { attachmentId: string; index: number; data: string };
    result: Record<string, never>;
  };
  'attach.end': {
    params: { attachmentId: string; hash: string };
    result: { path: string; size: number };
  };
  // A slice of a stored attachment, `length` capped at `attachment.limits.readBytes`. `session`,
  // when given, must exist and own the attachment (`not_found` otherwise); optional only so a
  // device that predates it still reads (protocol.md § 8). The same holds for `attach.delete`.
  'attach.read': {
    params: { attachmentId: string; offset: number; length: number; session?: string };
    result: { data: string; size: number; mime: string; name: string };
  };
  // Removes an attachment the operator took off the message before sending it.
  'attach.delete': {
    params: { attachmentId: string; session?: string };
    result: Record<string, never>;
  };
  // Operator command runner (ADR 0026): one-off, non-interactive command execution, reachable
  // only by a paired device and never exposed as an agent/`flux_*` tool. `shell.run` spawns
  // `sh -c <command>` with `cwd` defaulting to the repos dir (an optional `cwd` must resolve
  // inside it, else `bad_params`) and returns a `runId` at once; its output arrives as the
  // session-less `shell.output` / `shell.exited` ephemerals and is never logged. `conflict` when
  // this device already has an active run (one at a time). `shell.interrupt` escalates
  // SIGINT→SIGTERM→SIGKILL on that run; `not_found` for an unknown run or one owned by another
  // device, so a device can never kill another's run.
  'shell.run': {
    params: { command: string; cwd?: string };
    result: { runId: string };
  };
  'shell.interrupt': { params: { runId: string }; result: Record<string, never> };
}

export type RpcMethod = keyof RpcMethods;

export type RpcErrorCode =
  | 'bad_params'
  | 'not_found'
  | 'not_paired'
  | 'agent_unavailable'
  | 'git_error'
  | 'gh_error'
  | 'conflict'
  | 'dirty'
  | 'too_large'
  // A `daemon.update` target the daemon refuses outright (ADR 0022): not valid semver, not newer
  // than the running build, below the 1.0.0 floor, or a daemon running from source.
  | 'unsupported'
  | 'internal';

type ParamGuards = { [M in RpcMethod]: (value: unknown) => value is RpcMethods[M]['params'] };

const { isString, isBoolean, isInteger, isRecord, isArrayOf, isOneOf, isOptional } = guards;

const isEmpty = (v: unknown): v is Record<string, never> =>
  isRecord(v) && Object.keys(v).length === 0;

const withSession = (v: unknown): v is Record<string, unknown> & { session: string } =>
  isRecord(v) && isString(v['session']);

// `model`/`effort` are loose free-text (ADR 0023 § 3): the guard checks non-empty, not membership
// of an enum, since the two harnesses' vocabularies differ and both move every release.
const isFilledString = (v: unknown): v is string => isString(v) && v.length > 0;

// A restart's model/effort: a value to set, or `null` to clear.
const isSetting = (v: unknown): v is string | null => v === null || isFilledString(v);

export const rpcMethods: ParamGuards = {
  hello: (v): v is RpcMethods['hello']['params'] => isRecord(v) && isInteger(v['protocol'], 1),
  'events.sync': (v): v is RpcMethods['events.sync']['params'] =>
    withSession(v) && isInteger(v['since']),
  'sessions.list': isEmpty,
  'sessions.cost': withSession,
  'sessions.create': (v): v is RpcMethods['sessions.create']['params'] =>
    isRecord(v) &&
    isString(v['repo']) &&
    isString(v['branch']) &&
    isOptional(v['base'], isString) &&
    isOneOf(v['harness'], ['claude', 'pi', 'opencode']) &&
    isOptional(v['title'], isString) &&
    isOptional(v['agent'], isFilledString) &&
    isOptional(v['model'], isFilledString) &&
    isOptional(v['effort'], isFilledString) &&
    isOptional(v['parent'], isFilledString),
  'sessions.createHelp': (v): v is RpcMethods['sessions.createHelp']['params'] =>
    isRecord(v) && isFilledString(v['question']),
  'sessions.archive': (v): v is RpcMethods['sessions.archive']['params'] =>
    withSession(v) &&
    isOptional(v['removeWorktree'], isBoolean) &&
    isOptional(v['deleteBranch'], isBoolean) &&
    isOptional(v['discard'], isBoolean),
  'sessions.unarchive': withSession,
  'sessions.clear': withSession,
  'sessions.restart': (v): v is RpcMethods['sessions.restart']['params'] =>
    withSession(v) && isOptional(v['model'], isSetting) && isOptional(v['effort'], isSetting),
  'sessions.rename': (v): v is RpcMethods['sessions.rename']['params'] =>
    withSession(v) && isString(v['title']),
  ...treeMethods.params,
  'sessions.setMeter': (v): v is RpcMethods['sessions.setMeter']['params'] =>
    withSession(v) && isBoolean(v['on']),
  'sessions.setPreview': (v): v is RpcMethods['sessions.setPreview']['params'] =>
    withSession(v) && (v['url'] === null || isString(v['url'])),
  'agent.send': (v): v is RpcMethods['agent.send']['params'] =>
    withSession(v) &&
    isString(v['text']) &&
    isOptional(v['commentIds'], (c): c is string[] => isArrayOf(c, isString)) &&
    isOptional(v['replyTo'], (n): n is number => isInteger(n, 1)) &&
    isOptional(v['attachments'], (a): a is string[] => isArrayOf(a, isString)) &&
    isOptional(v['draftOf'], (n): n is number => isInteger(n, 1)),
  'agent.answer': (v): v is RpcMethods['agent.answer']['params'] =>
    withSession(v) && isString(v['askId']) && isString(v['answer']),
  'agent.interrupt': withSession,
  'comments.add': (v): v is RpcMethods['comments.add']['params'] =>
    withSession(v) && isCodeRef(v['ref']) && isString(v['text']),
  'comments.remove': (v): v is RpcMethods['comments.remove']['params'] =>
    withSession(v) && isString(v['commentId']),
  'git.status': withSession,
  'git.diff': (v): v is RpcMethods['git.diff']['params'] =>
    withSession(v) &&
    isOptional(v['path'], isString) &&
    isOptional(v['from'], isString) &&
    isOptional(v['to'], isString),
  'git.show': (v): v is RpcMethods['git.show']['params'] =>
    withSession(v) && isString(v['path']) && isString(v['rev']),
  'git.log': (v): v is RpcMethods['git.log']['params'] =>
    withSession(v) && isOptional(v['limit'], (n): n is number => isInteger(n, 1)),
  'git.commit': (v): v is RpcMethods['git.commit']['params'] =>
    withSession(v) &&
    isString(v['message']) &&
    isOptional(v['paths'], (p): p is string[] => isArrayOf(p, isString)),
  'git.push': (v): v is RpcMethods['git.push']['params'] =>
    withSession(v) && isOptional(v['setUpstream'], isBoolean),
  'git.pr': (v): v is RpcMethods['git.pr']['params'] =>
    withSession(v) &&
    isString(v['title']) &&
    isOptional(v['body'], isString) &&
    isOptional(v['base'], isString) &&
    isOptional(v['draft'], isBoolean),
  'fs.read': (v): v is RpcMethods['fs.read']['params'] => withSession(v) && isString(v['path']),
  'fs.write': (v): v is RpcMethods['fs.write']['params'] =>
    withSession(v) &&
    isString(v['path']) &&
    isString(v['content']) &&
    isOptional(v['ifMatch'], isString),
  'fs.list': (v): v is RpcMethods['fs.list']['params'] => withSession(v) && isString(v['path']),
  'repos.list': isEmpty,
  'pair.request': (v): v is RpcMethods['pair.request']['params'] =>
    isRecord(v) && isString(v['devPub']) && isString(v['proof']),
  'push.subscribe': (v): v is RpcMethods['push.subscribe']['params'] =>
    isRecord(v) && isRecord(v['subscription']),
  'presence.set': (v): v is RpcMethods['presence.set']['params'] =>
    isRecord(v) && (v['session'] === null || isString(v['session'])),
  'devices.list': isEmpty,
  'devices.remove': (v): v is RpcMethods['devices.remove']['params'] =>
    isRecord(v) && isString(v['deviceId']),
  'settings.get': isEmpty,
  'settings.set': settings.isPatch,
  'skills.list': isEmpty,
  'skills.write': (v): v is RpcMethods['skills.write']['params'] =>
    isRecord(v) && skillName.is(v['name']) && isString(v['body']),
  'skills.delete': (v): v is RpcMethods['skills.delete']['params'] =>
    isRecord(v) && skillName.is(v['name']),
  'daemon.update': (v): v is RpcMethods['daemon.update']['params'] =>
    isRecord(v) && isString(v['version']) && isOptional(v['now'], isBoolean),
  'daemon.checkUpdate': isEmpty,
  'attach.begin': (v): v is RpcMethods['attach.begin']['params'] =>
    withSession(v) && isString(v['name']) && isString(v['mime']) && isInteger(v['size']),
  'attach.chunk': (v): v is RpcMethods['attach.chunk']['params'] =>
    isRecord(v) && isString(v['attachmentId']) && isInteger(v['index']) && isString(v['data']),
  'attach.end': (v): v is RpcMethods['attach.end']['params'] =>
    isRecord(v) && isString(v['attachmentId']) && isString(v['hash']),
  'attach.read': (v): v is RpcMethods['attach.read']['params'] =>
    isRecord(v) &&
    isString(v['attachmentId']) &&
    isInteger(v['offset']) &&
    isInteger(v['length'], 1) &&
    v['length'] <= attachment.limits.readBytes &&
    isOptional(v['session'], isString),
  'attach.delete': (v): v is RpcMethods['attach.delete']['params'] =>
    isRecord(v) && isString(v['attachmentId']) && isOptional(v['session'], isString),
  'shell.run': (v): v is RpcMethods['shell.run']['params'] =>
    isRecord(v) && isFilledString(v['command']) && isOptional(v['cwd'], isFilledString),
  'shell.interrupt': (v): v is RpcMethods['shell.interrupt']['params'] =>
    isRecord(v) && isFilledString(v['runId']),
};
