import { access } from 'node:fs/promises';

import type { LocalCommit, Unpushed } from './create-git-service.ts';
import type { SessionRecord } from './create-session-store.ts';
import { DaemonError } from './daemon-error.ts';
import { dropHeldWrites } from './drop-held-writes.ts';
import type { HandlerContext } from './handler-context.ts';
import { restoreWorktree } from './housekeeping/restore-worktree.ts';
import { inside } from './inside.ts';
import { rejoinTree } from './tree/rejoin-tree.ts';
import { tellAdopted } from './tree/tell-adopted.ts';

// Ending a session and coming back (protocol.md § 7: `sessions.archive`, `sessions.unarchive`,
// `sessions.clear`, `sessions.restart`), and renaming it. Archiving always closes the agent;
// removing the worktree is the operator's call, refused while it holds work that exists nowhere
// else unless they say to discard it, or the daemon's once that work is merged (ADR 0063 slice 32),
// when an unarchive re-creates it from the branch.

export interface ArchiveParams {
  session: string;
  removeWorktree?: boolean;
  deleteBranch?: boolean;
  discard?: boolean;
}

export interface RestartParams {
  session: string;
  model?: string | null;
  effort?: string | null;
}

type Ctx = Pick<
  HandlerContext,
  | 'sessions'
  | 'git'
  | 'log'
  | 'attachments'
  | 'worktreesDir'
  | 'closeSupervisor'
  | 'forgetAgentSession'
  | 'context'
  | 'held'
  | 'comments'
  | 'chainGate'
  | 'attention'
  | 'router'
  | 'delivery'
  | 'holds'
  | 'inbox'
  | 'waits'
  | 'compacts'
  | 'replyLapsed'
  | 'pushes'
  | 'prPoller'
> &
  Partial<Pick<HandlerContext, 'supervisor'>> & {
    processes?: Pick<NonNullable<HandlerContext['processes']>, 'stopSession'>;
    mergedWorktree?: HandlerContext['mergedWorktree'];
  };

const exists = (path: string): Promise<boolean> =>
  access(path)
    .then(() => true)
    .catch(() => false);

const plural = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

// Writes held by a nudge sequence (ADR 0042 § 20) are dropped first, never delivered: a restart
// or clear waits for the next send, and an archive ends the session. After a restart or clear the
// operator's next send skips the nudge once, so stopping is the way to say "send it now".
// A manager's kept `/compact` (ADR 0056) goes too, before the close can wake it.
const dropHeld = (ctx: Ctx, session: string, reason: 'archive' | 'restart' | 'clear'): void => {
  ctx.compacts?.drop(session);
  const active = ctx.held.sequence(session) !== null || ctx.held.held(session).length > 0;
  if (!active) return;
  dropHeldWrites(ctx, session, reason);
  if (reason !== 'archive') ctx.held.setSkipNudge(session, true);
};

const closeAgent = async (ctx: Ctx, session: string): Promise<void> => {
  await ctx.closeSupervisor(session);
};

// What the agent started goes with an archive or a delete (ADR 0063 § 14.2), and with nothing
// else: an interrupt, a clear or a restart closes only the agent. A failed read of the process
// table is logged and the archive goes on, as the processes are no reason to keep the session.
const stopProcesses = async (ctx: Ctx, session: string): Promise<void> => {
  try {
    await ctx.processes?.stopSession(session);
  } catch (error) {
    console.error(
      `flux daemon: session ${session}: stopping its processes failed: ${String(error)}`,
    );
  }
};

// The commits a refusal names, so the operator can judge them; the rest are counted.
const shownCommits = 10;

const commitLine = (commit: LocalCommit): string =>
  `${commit.sha.slice(0, 7)} ${commit.subject}${commit.possiblyMerged ? ' (possibly merged)' : ''}`;

// What is at risk, worded as such (ADR 0039): files not committed, and the commits the delete
// would lose, each listed. A detached HEAD is said: the commits only it reaches are on no branch.
const dirtyMessage = (files: number, unpushed: Unpushed): string | null => {
  const { commits, detached } = unpushed;
  if (files === 0 && commits.length === 0) return null;
  const parts: string[] = [];
  if (files > 0) parts.push(`The worktree has ${plural(files, 'uncommitted file')}.`);
  if (commits.length > 0) {
    const merged = commits.filter((c) => c.possiblyMerged).length;
    const verb = commits.length === 1 ? 'exists' : 'exist';
    const hedge = merged === 0 ? '' : `, ${merged} possibly merged`;
    const hidden = commits.slice(shownCommits);
    const hiddenMerged = hidden.filter((c) => c.possiblyMerged).length;
    const hiddenHedge = hiddenMerged === 0 ? '' : `, ${hiddenMerged} possibly merged`;
    parts.push(
      [
        `${plural(commits.length, 'commit')} ${verb} only on this machine${hedge}:`,
        ...commits.slice(0, shownCommits).map((c) => commitLine(c)),
        ...(hidden.length > 0 ? [`and ${hidden.length} more${hiddenHedge}`] : []),
        ...(detached ? ['HEAD is detached.'] : []),
      ].join('\n'),
    );
  }
  return parts.join('\n');
};

// What removing the worktree, and deleting the branch when asked, would lose: a kept branch
// survives the worktree, so only the deleted one is passed.
const refuseDirty = async (
  ctx: Ctx,
  record: SessionRecord,
  deleteBranch: boolean,
): Promise<void> => {
  const [files, unpushed] = await Promise.all([
    ctx.git.status(record.worktree),
    ctx.git.unpushed(record.worktree, deleteBranch ? record.branch : null),
  ]);
  const message = dirtyMessage(files.length, unpushed);
  if (message !== null) throw new DaemonError('dirty', message);
};

// Only a worktree the daemon made (under its own directory) is ever removed: a row naming
// anything else, the repository itself above all, is refused before git sees it. A worktree
// already gone (removed by hand) has nothing to check; git is told, so the branch is free.
const removeWorktree = async (
  ctx: Ctx,
  record: SessionRecord,
  discard: boolean,
  deleteBranch: boolean,
): Promise<void> => {
  inside(ctx.worktreesDir, record.worktree);
  if (!(await exists(record.worktree))) {
    await ctx.git.pruneWorktrees(record.repo);
    return;
  }
  if (!discard) await refuseDirty(ctx, record, deleteBranch);
  await ctx.git.removeWorktree(record.repo, record.worktree, discard);
};

// A plain archive of merged work takes its worktree too (ADR 0063 slice 32) and nothing else: the
// log, the branch and the attachments stay, and the session stays under Archived, where the
// operator can still delete it, and an unarchive re-creates the worktree (restore-worktree.ts). Without `--force` git refuses a dirty worktree on its own as well.
// Any failure leaves the worktree as it was, and the archive stands. A worktree the daemon did not
// make (outside its directory) is never a candidate, so it is passed over without a word.
const ours = (ctx: Ctx, worktree: string): boolean => {
  try {
    inside(ctx.worktreesDir, worktree);
    return true;
  } catch {
    return false;
  }
};

const removeMerged = async (ctx: Ctx, record: SessionRecord): Promise<void> => {
  const merged = ctx.mergedWorktree;
  if (merged === undefined || !ours(ctx, record.worktree)) return;
  try {
    if (!(await exists(record.worktree)) || !(await merged(record))) return;
    await ctx.git.removeWorktree(record.repo, record.worktree, false);
  } catch (error) {
    console.error(
      `flux daemon: session ${record.session}: removing its merged worktree failed: ${String(error)}`,
    );
  }
};

// A delete that would lose work is refused before anything is touched (#222): the agent is not
// closed, no held write is dropped and no ask aborted. The check runs again after the close, as
// the agent may write files in between, and before the processes are stopped, so a delete
// refused then leaves them running.
const refuseDirtyFirst = async (ctx: Ctx, record: SessionRecord, params: ArchiveParams) => {
  if (params.removeWorktree !== true || params.discard === true) return;
  inside(ctx.worktreesDir, record.worktree);
  if (await exists(record.worktree)) await refuseDirty(ctx, record, params.deleteBranch === true);
};

// A manager waiting on the session (ADR 0046 § 1) hears nothing while the archive runs, then
// `archived` once the row is, or, if it is refused, gets one look at the session as it is then.
// `by`: the manager closing it (`flux_update` with `archive`), named in the notes the router writes.
const archive = async (
  ctx: Ctx,
  params: ArchiveParams,
  by?: string,
): Promise<Record<string, never>> => {
  const record = ctx.sessions.get(params.session);
  const told = { archived: false };
  ctx.waits?.archiving(record.session);
  try {
    return await archiveNow(ctx, params, record, { told, by });
  } finally {
    if (told.archived) ctx.waits?.archived(record.session);
    else ctx.waits?.archiveFailed(record.session);
  }
};

const archiveNow = async (
  ctx: Ctx,
  params: ArchiveParams,
  record: SessionRecord,
  { told, by }: { told: { archived: boolean }; by: string | undefined },
): Promise<Record<string, never>> => {
  await refuseDirtyFirst(ctx, record, params);
  dropHeld(ctx, record.session, 'archive');
  await closeAgent(ctx, record.session);
  await refuseDirtyFirst(ctx, record, params);
  // Once the agent can start no more, and before the worktree they may run in goes.
  await stopProcesses(ctx, record.session);
  if (params.removeWorktree === true) {
    await removeWorktree(ctx, record, params.discard === true, params.deleteBranch === true);
    if (params.deleteBranch === true) await ctx.git.deleteBranch(record.repo, record.branch);
    // Deleting the session (its worktree gone) takes the files the operator sent it (ADR 0020);
    // a plain archive keeps them, so a reopened session still shows its images.
    await ctx.attachments.removeSession(record.session);
    // And its settled inbox rows (ADR 0042 § 7, slice gap G3); the archive below moves open ones.
    ctx.inbox?.purge(record.session);
  } else {
    await removeMerged(ctx, record);
  }
  // Read again after the awaits, so of two archives that overlap only the first moves anything.
  const already = ctx.sessions.get(record.session).archived;
  // Its worktree removed, it is deleted: nothing is left to do with it, so the device lists it
  // nowhere (ADR 0063).
  ctx.sessions.setArchived(record.session, true, params.removeWorktree === true);
  told.archived = true;
  // Its waiting pushes go (ADR 0060 § 2.5).
  ctx.pushes?.cancel(record.session);
  // Its inbox, its children and the entries about it (ADR 0042 § 15), once: archiving an archived
  // session (to remove its worktree) moves nothing. The router logs its own faults.
  if (!already) {
    ctx.router?.archived(record.session, by);
    ctx.holds?.sweep();
    ctx.attention?.treeChanged();
  }
  ctx.router?.forget(record.session);
  ctx.delivery?.forget(record.session);
  ctx.forgetAgentSession(record.session);
  return {};
};

const unarchive = async (ctx: Ctx, session: string): Promise<Record<string, never>> => {
  const record = ctx.sessions.get(session);
  // Removed with merged work at the archive, it is re-created from the branch (slice 32).
  if (!(await exists(record.worktree))) await restoreWorktree(ctx, record);
  // Back into the manager tree without breaking its rules (ADR 0042 § 15).
  rejoinTree(ctx, record);
  ctx.sessions.setArchived(session, false);
  // A question pending from before the archive is no repeat of anything now (ADR 0042 § 19).
  ctx.router?.forget(session);
  ctx.holds?.sweep();
  ctx.attention?.treeChanged();
  // A manager back from the archive is a live parent again to the children it left (#226).
  tellAdopted(ctx);
  // Its published PRs wake it again (ADR 0063 § 13): the poller let them go at the archive. Last,
  // so a failed read cannot leave the unarchive half done.
  const { prPoller } = ctx;
  try {
    if (prPoller !== undefined)
      for (const event of ctx.log.prHistory(session)) prPoller.observe(event);
  } catch {
    // The unarchive stands; those PRs go unwatched until the session publishes or asks again.
  }
  return {};
};

// The `/clear` of a terminal session: the agent and its context go, the worktree and the log
// stay. The id is forgotten before the close, so a send racing it already starts fresh, and
// again after, in case the closing agent reported one while it drained. Resolves to the marker,
// for a send that was the clear (below) and answers with its seq.
const clear = async (ctx: Ctx, session: string): Promise<{ seq: number }> => {
  ctx.sessions.get(session);
  dropHeld(ctx, session, 'clear');
  ctx.sessions.setAgentSessionId(session, null);
  // The meter's span starts again (supervisor-meter.ts) before the close, so a send racing it
  // reads near enough the fresh context's, and again after, dropping most of the closing agent's
  // last calls (and any the racing send's turn made meanwhile).
  ctx.sessions.startMeterSpan(session, 'clear');
  await closeAgent(ctx, session);
  ctx.sessions.setAgentSessionId(session, null);
  ctx.sessions.startMeterSpan(session, 'clear');
  ctx.forgetAgentSession(session);
  // A fresh context has no size until its first model call, and both levels are armed again.
  ctx.context.cleared(session);
  const marker = ctx.log.append(session, { type: 'session.cleared', payload: {} });
  return { seq: marker.seq };
};

// A bare `/clear` sent as a message is this clear, not the agent's (ADR 0034): the operator
// types it out of habit, and the agent's own, where it has one, leaves the box knowing nothing.
// Bare, so `/clear this up` is a message like any other, as `/compact <focus>` is.
const isClearCommand = (text: string): boolean => text.trim() === '/clear';

// A restart's model or effort (ADR 0032): a string sets it, null clears it to the box's default,
// absent keeps it. Trimmed, since the value becomes a flag; blank is refused rather than spawning
// `--model ""`, which would end the session it was meant to change.
const setting = (value: string | null | undefined, name: string): string | null | undefined => {
  if (value === undefined || value === null) return value;
  const trimmed = value.trim();
  if (trimmed === '') throw new DaemonError('bad_params', `${name} is blank`);
  return trimmed;
};

// The agent goes and the next send spawns it again, resuming its context, with the model and
// effort on the row. The row is written before the close, so a send that is not queued behind
// this one (a manager's, over the control socket) already spawns the new spec, and again after
// it: the closing agent may still confirm an effort set in-band (ADR 0031), which would
// otherwise land over the one just asked for.
const restart = async (ctx: Ctx, params: RestartParams): Promise<Record<string, never>> => {
  const before = ctx.sessions.get(params.session).model;
  const model = setting(params.model, 'model');
  const effort = setting(params.effort, 'effort');
  const write = (): void => {
    if (model !== undefined) ctx.sessions.setModel(params.session, model);
    if (effort !== undefined) ctx.sessions.setEffort(params.session, effort);
  };
  write();
  dropHeld(ctx, params.session, 'restart');
  await closeAgent(ctx, params.session);
  write();
  // Another model may have another window: the level is not judged against the old one until
  // the next reading names the new (ADR 0042 § 20).
  if (model !== undefined && (model ?? undefined) !== before)
    ctx.context.windowCleared(params.session);
  return {};
};

// The title is the tab's label and nothing else, so a rename touches only the row and the log,
// archived or not. Whitespace is trimmed; a title that is nothing but whitespace would leave a
// blank tab, and one longer than a tab could ever show is refused rather than logged forever.
// `by` is the manager renaming it (`flux_update` with a `title`), logged as the audit; absent for the
// operator.
const titleLimit = 200;

const rename = (
  ctx: Pick<Ctx, 'sessions' | 'log'>,
  session: string,
  title: string,
  by?: string,
): Record<string, never> => {
  ctx.sessions.get(session);
  const trimmed = title.trim();
  if (trimmed === '') throw new DaemonError('bad_params', 'title is empty');
  if (trimmed.length > titleLimit) {
    throw new DaemonError('bad_params', `title is longer than ${titleLimit} characters`);
  }
  ctx.sessions.setTitle(session, trimmed);
  const payload = by === undefined ? { title: trimmed } : { title: trimmed, by };
  ctx.log.append(session, { type: 'session.renamed', payload });
  return {};
};

// The session meter (supervisor-meter.ts) is read at each write, so the next one follows the flag;
// nothing is logged, since the line never reaches the log either.
const setMeter = (ctx: Ctx, session: string, on: boolean): Record<string, never> => {
  ctx.sessions.setMeter(session, on);
  return {};
};

// The Preview tab's URL (ADR 0044), checked by the store. Like a message, it is refused on an
// archived session, which is read-only until it is reopened. Logged so every device's summary follows
// (`session.preview`), on the live stream and on replay.
const setPreview = (ctx: Ctx, session: string, url: string | null): Record<string, never> => {
  if (ctx.sessions.get(session).archived) {
    throw new DaemonError('bad_params', `session ${session} is archived`);
  }
  ctx.sessions.setPreview(session, url);
  ctx.log.append(session, { type: 'session.preview', payload: { url } });
  return {};
};

export const sessionLifecycle: {
  archive: typeof archive;
  unarchive: typeof unarchive;
  clear: typeof clear;
  isClearCommand: typeof isClearCommand;
  restart: typeof restart;
  rename: typeof rename;
  setMeter: typeof setMeter;
  setPreview: typeof setPreview;
} = { archive, unarchive, clear, isClearCommand, restart, rename, setMeter, setPreview };
