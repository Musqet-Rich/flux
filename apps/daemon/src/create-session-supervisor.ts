import type { Attachment, CodeRef } from '@flux/protocol';
import { attachment } from '@flux/protocol';

import type { ImageBlock } from './attachment-images.ts';
import { attachmentImages } from './attachment-images.ts';
import { contextWindow } from './claude/context-window.ts';
import type { AgentProcess } from './claude/spawn-claude.ts';
import type { ContextSequence } from './create-context-sequence.ts';
import { createContextSequence } from './create-context-sequence.ts';
import { DaemonError } from './daemon-error.ts';
import { nudgeTexts } from './nudge-texts.ts';
import { renderPrompt } from './render-prompt.ts';
import type { Context } from './supervisor-context.ts';
import { supervisorContext } from './supervisor-context.ts';
import type {
  AttachedRecord,
  Mapped,
  Reply,
  SendFrom,
  SessionSupervisor,
  SupervisorOptions,
} from './supervisor-types.ts';

export type {
  AgentAdapter,
  AttachedRecord,
  Mapped,
  RunningSpec,
  SendFrom,
  SessionSupervisor,
  SpawnRequest,
  SupervisorOptions,
} from './supervisor-types.ts';

// One session = one agent process + one worktree + one event stream (architecture.md § Daemon).
// The supervisor owns the process lifecycle and is the only writer to this session's log. Which
// agent it is speaking to is the adapter's business: a stateful line mapper (read side) and a
// spawn function (write side), both chosen by the pool from the session's agent kind. A nudge
// sequence (create-context-sequence.ts) may hold a write and send its own steps first.
const { append, changedFile, checkHead, lastSpec, restates, setState, stamped } = supervisorContext;

const operatorAt = (ctx: Context): boolean => ctx.operatorTurn || ctx.queued.includes('operator');

// A write while a turn runs waits for it (or joins it); any other starts a turn of its own. A
// nudge sequence's own sends at a turn end start a turn while the session is reported running.
const markWrite = (ctx: Context, from: SendFrom, startsTurn: boolean): void => {
  if (!startsTurn) {
    ctx.queued.push(from);
    return;
  }
  ctx.operatorTurn = from === 'operator';
  ctx.queued = [];
  ctx.fromSend = true;
  ctx.started = false;
};

// A write starts a turn unless one is running or waiting on an answer. Nothing sent before the
// session was last reported idle is counted as still waiting to start a turn (Claude may have
// folded it into the turn that ended), so the next write after an idle is always treated as
// turn-starting, and checked: the safe direction when unsure (ADR 0042 § 20).
const startsTurn = (ctx: Context): boolean =>
  ctx.state !== 'running' && ctx.state !== 'waiting_user';

// A main-agent model call's prompt size goes to the devices as `agent.context` and to the
// tracker as a reading; a main-agent compaction to the tracker (ADR 0042 § 20).
const observeContext = (ctx: Context, mapped: Mapped): void => {
  if (mapped.context !== undefined) {
    const window = contextWindow(mapped.context.model);
    ctx.emitEphemeral({
      type: 'agent.context',
      session: ctx.session,
      ...mapped.context,
      ...(window === undefined ? {} : { window }),
    });
    const inSequence = ctx.sequence?.inSequence() ?? false;
    const { tokens } = mapped.context;
    const level = ctx.context?.reading(ctx.session, tokens, window, operatorAt(ctx), inSequence);
    if (level !== undefined) ctx.sequence?.seen(level);
  }
  if (mapped.compacted !== undefined) {
    ctx.context?.compacted(ctx.session, mapped.compacted.postTokens);
  }
};

// The check once per turn, as it ends; a stream that says so again while idle is not one. A
// nudge sequence may keep the session reported running, sending its next step. Every turn end
// resets the bookkeeping to a known state: writes sent during the turn either joined it or start
// the next, which is then checked as one the session started itself, so nothing drifts when
// Claude folds a write in or a held command starts no turn.
const turnEnded = async (ctx: Context, mapped: Mapped): Promise<void> => {
  const fromSend = ctx.fromSend;
  const unconsumed = ctx.queued.length > 0;
  ctx.operatorTurn = ctx.queued.includes('operator');
  ctx.queued = [];
  ctx.fromSend = false;
  ctx.started = false;
  if (ctx.state === 'idle') return;
  await checkHead(ctx);
  const errored = mapped.turnError === true;
  const keep = (await ctx.sequence?.turnEnded({ fromSend, unconsumed, errored })) ?? false;
  if (!keep) setState(ctx, 'idle');
};

const handleLine = async (ctx: Context, line: string): Promise<void> => {
  const mapped = ctx.adapter.mapLine(line);
  if (mapped === null) return;
  if (mapped.agentSessionId !== undefined && mapped.agentSessionId !== ctx.agentSessionId) {
    ctx.agentSessionId = mapped.agentSessionId;
    ctx.sessions.setAgentSessionId(ctx.session, ctx.agentSessionId);
  }
  if (mapped.running === true || mapped.context !== undefined || mapped.compacting === true) {
    ctx.started = true;
  }
  if (mapped.running === true) setState(ctx, 'running');
  if (mapped.delta !== undefined) {
    const forSeq = ctx.log.lastSeq(ctx.session) + 1;
    ctx.emitEphemeral({ type: 'delta', session: ctx.session, forSeq, text: mapped.delta });
  }
  if (mapped.thinking !== undefined) {
    ctx.emitEphemeral({ type: 'agent.thinking', session: ctx.session, ...mapped.thinking });
  }
  if (mapped.vcsChanged !== undefined) {
    ctx.emitEphemeral({ type: 'vcs.changed', session: ctx.session, kind: mapped.vcsChanged });
    await checkHead(ctx);
  }
  ctx.sequence?.line(mapped);
  observeContext(ctx, mapped);
  for (const event of mapped.events) append(ctx, stamped(ctx, event));
  if (mapped.chosen !== undefined && mapped.chosen.effort !== ctx.effort) {
    ctx.effort = mapped.chosen.effort;
    ctx.sessions.setEffort(ctx.session, ctx.effort);
  }
  if (mapped.spec !== undefined && !restates(mapped.spec, ctx.spec)) {
    ctx.spec = mapped.spec;
    append(ctx, { type: 'agent.spec', payload: mapped.spec });
  }
  if (mapped.filesChanged === true) {
    const files = (await ctx.git.status(ctx.worktree)).map((f) => changedFile(f));
    append(ctx, { type: 'files.changed', payload: { files } });
  }
  if (mapped.turnEnded === true) await turnEnded(ctx, mapped);
};

// A nudge sequence may carry on past the exit (a crash nobody caused, a step's time limit),
// keeping the session reported running; any other exit ends it. The tracker hears after the
// sequence, so a failure the sequence folded into the idle push is kept for it when the sequence
// carries on, and pushed on its own when no idle push will come.
const handleExit = async (ctx: Context, code: number | null, stderr: string): Promise<void> => {
  ctx.agent = null;
  ctx.operatorTurn = false;
  ctx.queued = [];
  ctx.fromSend = false;
  ctx.started = false;
  ctx.adapter.reset();
  const cause = ctx.closing ? 'close' : ctx.interrupting ? 'interrupt' : 'other';
  ctx.interrupting = false;
  const carriesOn = (await ctx.sequence?.exited(cause)) ?? false;
  ctx.context?.exited(ctx.session, carriesOn);
  if (!ctx.closing && !carriesOn) {
    const why = code === null ? 'agent killed' : `agent exited with ${code}`;
    setState(ctx, 'ended', stderr === '' ? why : `${why}: ${stderr}`);
  }
};

const ensureAgent = (ctx: Context): AgentProcess => {
  if (ctx.agent !== null) return ctx.agent;
  const resume = ctx.agentSessionId === null ? {} : { resume: ctx.agentSessionId };
  const effort = ctx.effort === undefined ? {} : { effort: ctx.effort };
  const agent = ctx.spawn({ cwd: ctx.worktree, session: ctx.session, ...resume, ...effort });
  agent.onLine((line) => {
    ctx.queue = ctx.queue.then(() => handleLine(ctx, line));
  });
  agent.onExit((code) => {
    const stderr = agent.stderr();
    ctx.queue = ctx.queue.then(() => handleExit(ctx, code, stderr));
  });
  ctx.agent = agent;
  return agent;
};

// One turn's input to the agent, whoever wrote it: a write delivered as it arrived, or a nudge
// sequence's step or held writes. Synchronous, so a write's log row and its delivery are never
// separated by another write's. A `/model` naming one may move to a model with another window
// (ADR 0042 § 20).
const deliver = (
  ctx: Context,
  prompt: string,
  images: ImageBlock[],
  files: AttachedRecord[],
  from: SendFrom,
  starts: boolean,
): void => {
  markWrite(ctx, from, starts);
  ctx.context?.sent(ctx.session, nudgeTexts.estimate(prompt, files));
  if (/^\/model\s+\S/u.test(prompt.trim())) ctx.context?.windowCleared(ctx.session);
  ensureAgent(ctx).send(prompt, images);
  setState(ctx, 'running');
};

const fileContent = (ctx: Context, ref: CodeRef): Promise<string | null> =>
  ctx.git.show(ctx.worktree, ref.path, ref.rev).then(
    (file) => (file.binary ? null : file.content),
    () => null,
  );

const logged = (files: AttachedRecord[]): Attachment[] =>
  files.map(({ id, name, mime, size }) => ({
    id,
    name,
    mime,
    size,
    image: attachment.isImage(mime, size),
  }));

// HEAD may have moved while no agent ran (the operator, on the box): a move logged before the
// message it precedes, and after the last agent's lines. A line that failed (git in a worktree
// gone from under it) has rejected the queue; that is not this message's error to raise.
const headBeforeSpawn = (ctx: Context): Promise<void> => {
  ctx.spawnCheck ??= ctx.queue
    .catch(() => {})
    .then(() => checkHead(ctx))
    .finally(() => {
      ctx.spawnCheck = null;
    });
  return ctx.spawnCheck;
};

const closedMeanwhile = (): DaemonError =>
  new DaemonError('conflict', 'the session closed while the message was being prepared');

interface Outgoing {
  text: string;
  refs: CodeRef[];
  commentIds: string[];
  reply: Reply | null;
  attachments: AttachedRecord[];
  from: SendFrom;
  draftOf?: number;
}

const senderOf = (from: SendFrom) => {
  if (typeof from === 'object') return { kind: 'manager' as const, manager: from.manager };
  return { kind: from };
};

// A write is delivered as it arrives, or held while a nudge sequence runs first: logged at once
// with `deferred`, so its seq is the caller's as usual, and delivered later without a new row.
const send = async (ctx: Context, out: Outgoing): Promise<number> => {
  const { closes } = ctx;
  const { text, refs, reply, attachments } = out;
  const [contents, images] = await Promise.all([
    Promise.all(refs.map((ref) => fileContent(ctx, ref))),
    attachmentImages(attachments),
  ]);
  // Refused before the head check as well as after it, so a close that came while the refs and
  // images were read does not have the check write to a session being archived. After the last
  // check nothing is awaited until the write is logged and sent (or held).
  if (ctx.closes !== closes) throw closedMeanwhile();
  if (ctx.agent === null) await headBeforeSpawn(ctx);
  if (ctx.closes !== closes) throw closedMeanwhile();
  const admission = ctx.sequence?.admit(text, out.from, startsTurn(ctx)) ?? 'pass';
  const payload = {
    text,
    ...(refs.length === 0 ? {} : { refs }),
    ...(out.commentIds.length === 0 ? {} : { commentIds: out.commentIds }),
    ...(reply === null ? {} : { replyTo: reply.seq }),
    ...(attachments.length === 0 ? {} : { attachments: logged(attachments) }),
    ...(admission === 'pass' ? {} : { deferred: true }),
    ...(out.draftOf === undefined ? {} : { draftOf: out.draftOf }),
  };
  const event = append(ctx, { type: 'msg.user', payload });
  const prompt = renderPrompt({ text, refs, contents, reply, attachments });
  if (admission === 'pass') {
    deliver(ctx, prompt, images, attachments, out.from, startsTurn(ctx));
    return event.seq;
  }
  const kind = nudgeTexts.kindOf(text);
  const held = { seq: event.seq, sender: senderOf(out.from), kind, prompt, files: attachments };
  await ctx.sequence?.hold(held, admission === 'start');
  return event.seq;
};

const sequenceOf = (ctx: Context): ContextSequence | null => {
  const { context, held } = ctx;
  if (context === undefined || held === undefined) return null;
  return createContextSequence(
    {
      session: ctx.session,
      worktree: ctx.worktree,
      held,
      tracker: context,
      drops: { log: ctx.log, held, comments: ctx.comments ?? { unmark: () => {} }, emit: ctx.emit },
      record: () => ctx.sessions.get(ctx.session),
      lastSeq: () => ctx.log.lastSeq(ctx.session),
      logUser: (text) => append(ctx, { type: 'msg.user', payload: { text } }),
      // Nothing is sent, and no agent spawned, if the session closed while the images were read.
      deliver: async (prompt, files, from, starts) => {
        const { closes } = ctx;
        const images = await attachmentImages(files);
        if (ctx.closes !== closes) return false;
        deliver(ctx, prompt, images, files, from, starts);
        return true;
      },
      closes: () => ctx.closes,
      interrupt: () => ctx.agent?.interrupt(),
      started: () => ctx.started,
      idle: () => {
        setState(ctx, 'idle');
      },
      serial: (work) => {
        ctx.queue = ctx.queue.catch(() => {}).then(work);
      },
    },
    ctx.sequenceLimits,
  );
};

const initial = (options: SupervisorOptions): Context => {
  const ctx: Context = {
    ...options,
    session: options.record.session,
    worktree: options.record.worktree,
    head: options.record.head ?? options.record.branch,
    spawnCheck: null,
    state: options.record.state,
    agentSessionId: options.record.agentSessionId,
    spec: lastSpec(options.log, options.record.session),
    effort: options.record.effort,
    agent: null,
    closing: false,
    closes: 0,
    queue: Promise.resolve(),
    operatorTurn: false,
    queued: [],
    fromSend: false,
    started: false,
    interrupting: false,
    sequence: null,
  };
  ctx.sequence = sequenceOf(ctx);
  return ctx;
};

// The agent is gone on purpose (stop, archive, restart), so a session caught mid-turn is idle
// now, not running forever: the next message resumes it.
const close = async (ctx: Context): Promise<void> => {
  ctx.closing = true;
  ctx.closes += 1;
  if (ctx.agent !== null) await ctx.agent.close();
  await ctx.queue;
  // A message waiting on its head check is refused once this returns (`closes`); waiting
  // for a check already running keeps its `setHead` from landing on a session being archived.
  await ctx.spawnCheck;
  if (ctx.state === 'running' || ctx.state === 'waiting_user') {
    setState(ctx, 'idle', 'agent closed');
  }
};

export const createSessionSupervisor = (options: SupervisorOptions): SessionSupervisor => {
  const ctx = initial(options);
  return {
    send: (
      text,
      refs = [],
      commentIds = [],
      reply = null,
      attachments = [],
      from = 'other',
      draftOf,
    ) =>
      send(ctx, {
        text,
        refs,
        commentIds,
        reply,
        attachments,
        from,
        ...(draftOf === undefined ? {} : { draftOf }),
      }),
    // An answer that lands after close (the ask's connection dropping with the agent) must not
    // put a closed session back to running.
    waiting: (on, from = 'other') => {
      if (ctx.closing) return;
      if (!on && from === 'operator') ctx.operatorTurn = true;
      setState(ctx, on ? 'waiting_user' : 'running');
    },
    interrupt: () => {
      if (ctx.agent === null) return;
      ctx.interrupting = true;
      ctx.agent.interrupt();
    },
    close: () => close(ctx),
    kill: () => {
      ctx.closing = true;
      ctx.closes += 1;
      ctx.agent?.kill();
    },
    state: () => ctx.state,
    ...sequenceMethods(ctx),
  };
};

// The nudge sequence's side of the supervisor (ADR 0042 § 20); with no sequence, nothing is held
// or refused and a `flux_compact` is sent as it always was.
const sequenceMethods = (
  ctx: Context,
): Pick<SessionSupervisor, 'holds' | 'holdsOperator' | 'refusal' | 'compact' | 'resume'> => ({
  holds: (seq) => ctx.sequence?.holds(seq) ?? false,
  holdsOperator: () => ctx.sequence?.holdsOperator() ?? false,
  refusal: (tool) => ctx.sequence?.refusal(tool) ?? null,
  compact: async (focus) => {
    if (ctx.sequence?.compact(focus) === true) return;
    const text = focus === undefined ? '/compact' : `/compact ${focus}`;
    await send(ctx, {
      text,
      refs: [],
      commentIds: [],
      reply: null,
      attachments: [],
      from: 'other',
    });
  },
  resume: async () => {
    await ctx.sequence?.resume();
  },
});
