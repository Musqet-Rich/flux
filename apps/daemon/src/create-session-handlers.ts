import type { CodeRef, RpcMethods, SessionSummary } from '@flux/protocol';
import { attachment, protocolVersion } from '@flux/protocol';

import type { Peer } from './create-device-channels.ts';
import type { TreeHandlers } from './create-tree-handlers.ts';
import { createTreeHandlers } from './create-tree-handlers.ts';
import { DaemonError } from './daemon-error.ts';
import type { HandlerContext } from './handler-context.ts';
import { quotedMessage } from './quoted-message.ts';
import { sessionCost } from './session-cost.ts';
import { sessionCreateOps } from './session-create-ops.ts';
import { sessionLifecycle } from './session-lifecycle.ts';
import { version } from './version.ts';

// Session, agent, comment and event methods of protocol.md § 7.

export type SessionHandlers = Pick<
  {
    [M in keyof RpcMethods]: (
      params: RpcMethods[M]['params'],
      peer: Peer,
    ) => Promise<RpcMethods[M]['result']>;
  },
  | 'hello'
  | 'events.sync'
  | 'sessions.list'
  | 'sessions.cost'
  | 'sessions.create'
  | 'sessions.createHelp'
  | 'sessions.archive'
  | 'sessions.unarchive'
  | 'sessions.clear'
  | 'sessions.restart'
  | 'sessions.rename'
  | 'sessions.setMeter'
  | 'sessions.setPreview'
  | 'agent.send'
  | 'agent.answer'
  | 'agent.interrupt'
  | 'comments.add'
  | 'comments.remove'
>;

// The message a reply answers, read from the log so the quote the agent sees is the log's text.
// `log.read` is per session, so a seq from another session's log is not found here.
const quoted = (ctx: HandlerContext, session: string, seq: number) => {
  const event = ctx.log.read(session, seq - 1, 1).events.find((e) => e.seq === seq);
  const reply = quotedMessage(event);
  if (reply === null) {
    throw new DaemonError('bad_params', `replyTo ${seq} is not a message in this session`);
  }
  return reply;
};

// The attachments a message names must be complete, the session's own, and within the
// per-message cap together (ADR 0020); the store checks the first two.
const attached = (ctx: HandlerContext, session: string, ids: string[]) => {
  if (new Set(ids).size !== ids.length) {
    throw new DaemonError('bad_params', 'an attachment is named twice');
  }
  const files = ctx.attachments.get(session, ids);
  const total = files.reduce((sum, f) => sum + f.size, 0);
  if (total > attachment.limits.messageBytes) {
    throw new DaemonError('too_large', 'attachments on one message may total at most 50 MiB');
  }
  return files;
};

interface Sent {
  seq: number;
  deferred: () => boolean;
}

// The routing core hears of the operator's write (ADR 0042): the router and delivery mark it as
// theirs, and the session's managers are held off while the operator is there (§ 5).
// A write a nudge sequence holds (`deferred`, asked when the settle window ends) waits for its
// batch, however long that takes.
const operatorSent = (ctx: HandlerContext, session: string, text: string, sent: Sent): void => {
  ctx.router?.operatorWrote(session, sent.seq);
  ctx.delivery?.operatorWrote(session);
  ctx.holds?.sent(session, text, sent.seq, sent.deferred);
  ctx.attention?.operatorWrote(session);
};

const sendMessage = async (
  ctx: HandlerContext,
  params: RpcMethods['agent.send']['params'],
): Promise<{ seq: number }> => {
  const record = ctx.sessions.get(params.session);
  // An archived session has no agent to take a message (ADR 0018), and one started for it would
  // run in a worktree that may be gone; the device reopens it first. Refused the way the manager
  // verbs refuse an archived target (manager-control.ts), the clear included.
  if (record.archived) {
    throw new DaemonError('bad_params', `session ${record.session} is archived`);
  }
  // A bare `/clear` is the clear (session-lifecycle.ts), answered with the marker's seq. The
  // pending comments a device names on every send are about the code and go with the next
  // message (ADR 0018), so they stay pending, unmarked; a reply or a file has no message to
  // ride on and is refused rather than lost.
  if (sessionLifecycle.isClearCommand(params.text)) {
    if (params.replyTo !== undefined || (params.attachments?.length ?? 0) > 0) {
      throw new DaemonError('bad_params', '/clear takes no reply or attachments');
    }
    return sessionLifecycle.clear(ctx, params.session);
  }
  const commentIds = params.commentIds ?? [];
  const comments = ctx.comments.get(params.session, commentIds);
  const refs: CodeRef[] = comments.map((c) => c.ref);
  const reply = params.replyTo === undefined ? null : quoted(ctx, params.session, params.replyTo);
  const ids = params.attachments ?? [];
  const files = attached(ctx, params.session, ids);
  const supervisor = ctx.supervisor(record);
  const { text, draftOf } = params;
  // Queued inbox entries ride along with it to a `chain` manager (ADR 0042 § 7).
  const ride = () => ctx.delivery?.rideAlong(params.session) ?? null;
  const seq = await supervisor.send(
    text,
    refs,
    commentIds,
    reply,
    files,
    'operator',
    draftOf,
    ride,
  );
  operatorSent(ctx, params.session, text, { seq, deferred: () => supervisor.holds(seq) });
  if (ids.length > 0) ctx.attachments.markSent(ids, seq);
  if (commentIds.length > 0) {
    ctx.comments.markSent(commentIds, seq);
    ctx.log.append(params.session, { type: 'comment.sent', payload: { commentIds, msgSeq: seq } });
  }
  return { seq };
};

// Attention and the router are told before the agent is interrupted, the router only when a turn
// is there to stop, so the turn's end reads as the operator's, never a crash (ADR 0042 § 4).
const interrupt = (ctx: HandlerContext, session: string): Promise<Record<string, never>> => {
  const supervisor = ctx.supervisor(ctx.sessions.get(session));
  // Attention marks the interrupt either way (ADR 0042 § 17); a manager's kept `/compact` (ADR
  // 0056) is dropped, as the operator stopped the session on purpose.
  ctx.attention?.interrupted(session);
  ctx.compacts?.drop(session);
  const state = supervisor.state();
  if (state === 'running' || state === 'waiting_user') {
    ctx.router?.interrupted(session);
    ctx.delivery?.interrupted(session);
    ctx.holds?.interrupted(session);
  }
  supervisor.interrupt();
  return Promise.resolve({});
};

// The session list as a device gets it: the unread seqs a running turn kept in memory written
// first (attention-row.ts), so a reconnect counts what it missed.
const listed = (ctx: HandlerContext): SessionSummary[] => {
  ctx.attention?.flush();
  return ctx.sessions.list();
};

// The tree methods ride along here (create-tree-handlers.ts), keeping the root's imports in limit.
// `alerts`: the notifier stamps live frames (ADR 0042 § 13, create-daemon.ts).
const hello = (ctx: HandlerContext, peer: Peer): Promise<RpcMethods['hello']['result']> => {
  if (peer.device !== null) ctx.devices.touch(peer.device.deviceId);
  return Promise.resolve({
    protocol: protocolVersion,
    daemon: ctx.daemonName,
    sessions: listed(ctx),
    vapidPublicKey: ctx.vapidPublicKey,
    agents: ctx.agents,
    version,
    home: ctx.home,
    context: true,
    alerts: true,
    preview: true,
    // The tree rows' data and the operator's tree calls (ADR 0042 § 17), both sent while the
    // chain gate is open, so never before the flip.
    ...(ctx.attention?.live() === true ? { attention: true, hierarchy: true } : {}),
  });
};

export const createSessionHandlers = (ctx: HandlerContext): SessionHandlers & TreeHandlers => ({
  hello: (_p, peer) => hello(ctx, peer),
  'events.sync': (p) => Promise.resolve(ctx.log.read(p.session, p.since)),
  'sessions.list': () => Promise.resolve(listed(ctx)),
  'sessions.cost': (p) => Promise.resolve(sessionCost(ctx.log, ctx.sessions.get(p.session))),
  'sessions.create': (p) => sessionCreateOps.fromParams(ctx, p),
  'sessions.createHelp': (p) => sessionCreateOps.help(ctx, p),
  'sessions.archive': (p) => sessionLifecycle.archive(ctx, p),
  'sessions.unarchive': (p) => sessionLifecycle.unarchive(ctx, p.session),
  'sessions.clear': async (p) => {
    await sessionLifecycle.clear(ctx, p.session);
    return {};
  },
  'sessions.restart': (p) => sessionLifecycle.restart(ctx, p),
  'sessions.rename': (p) => Promise.resolve(sessionLifecycle.rename(ctx, p.session, p.title)),
  ...createTreeHandlers(ctx),
  'sessions.setMeter': (p) => Promise.resolve(sessionLifecycle.setMeter(ctx, p.session, p.on)),
  'sessions.setPreview': (p) => Promise.resolve(sessionLifecycle.setPreview(ctx, p.session, p.url)),
  'agent.send': (p) => sendMessage(ctx, p),
  'agent.answer': (p) => {
    if (!ctx.asks.answer(p.askId, p.answer)) throw new DaemonError('not_found', 'no such ask');
    return Promise.resolve({});
  },
  'agent.interrupt': (p) => interrupt(ctx, p.session),
  'comments.add': (p) => {
    ctx.sessions.get(p.session);
    const { commentId, ref, text } = ctx.comments.add(p.session, p.ref, p.text);
    ctx.log.append(p.session, { type: 'comment.added', payload: { commentId, ref, text } });
    return Promise.resolve({ commentId });
  },
  'comments.remove': (p) => {
    ctx.comments.remove(p.session, p.commentId);
    ctx.log.append(p.session, { type: 'comment.removed', payload: { commentId: p.commentId } });
    return Promise.resolve({});
  },
});
