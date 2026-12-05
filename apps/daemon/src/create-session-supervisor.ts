import type { ImageBlock } from './attachment-images.ts';
import { attachmentImages } from './attachment-images.ts';
import { contextWindow } from './claude/context-window.ts';
import type { ContextSequence } from './create-context-sequence.ts';
import { createContextSequence } from './create-context-sequence.ts';
import { nudgeTexts } from './nudge-texts.ts';
import { renderPrompt } from './render-prompt.ts';
import type { Context } from './supervisor-context.ts';
import { supervisorContext } from './supervisor-context.ts';
import { supervisorTurns } from './supervisor-turns.ts';
import type { Outgoing } from './supervisor-write.ts';
import { supervisorWrite } from './supervisor-write.ts';
import type {
  AttachedRecord,
  Mapped,
  RideAlong,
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
const {
  append,
  changedFile,
  checkHead,
  lastSpec,
  meter,
  restates,
  setState,
  stamped,
  turnStarted,
} = supervisorContext;
const turnProvenance = supervisorContext.provenance;

const { markWrite, operatorAt, startsTurn } = supervisorTurns;
const { closedMeanwhile, fileContent, payloadOf, rideOf, senderOf } = supervisorWrite;
const { stepper, stepped } = supervisorContext.managerStep;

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
    meter.reading(ctx, tokens);
    if (level !== undefined) ctx.sequence?.seen(level);
  }
  if (mapped.compacted !== undefined) {
    ctx.context?.compacted(ctx.session, mapped.compacted.postTokens);
    meter.compacted(ctx);
  }
};

// The check once per turn, as it ends; a stream that says so again while idle is not one, unless
// a nudge sequence is under way: it may be waiting on that turn (one the harness started with no
// `status: requesting`, so the session never showed it running). A nudge sequence may keep the
// session reported running, sending its next step.
const turnEnded = async (ctx: Context, mapped: Mapped): Promise<void> => {
  const { fromSend, unconsumed } = supervisorTurns.ended(ctx);
  const self = turnProvenance.selfOnly(ctx);
  turnProvenance.ended(ctx, unconsumed);
  if (ctx.state === 'idle' && ctx.sequence?.active() !== true) return;
  await checkHead(ctx);
  const errored = mapped.turnError === true;
  const keep = (await ctx.sequence?.turnEnded({ fromSend, unconsumed, errored, self })) ?? false;
  if (!keep) setState(ctx, 'idle');
};

const handleLine = async (ctx: Context, line: string): Promise<void> => {
  const mapped = ctx.adapter.mapLine(line);
  if (mapped === null) return;
  if (mapped.agentSessionId !== undefined && mapped.agentSessionId !== ctx.agentSessionId) {
    ctx.agentSessionId = mapped.agentSessionId;
    ctx.sessions.setAgentSessionId(ctx.session, ctx.agentSessionId);
  }
  if (
    mapped.turnStart === true ||
    mapped.running === true ||
    mapped.context !== undefined ||
    mapped.compacting === true
  ) {
    // A turn's first line logs its `turn.started` when its edge could not (ADR 0042 § 4).
    const running = ctx.state === 'running' || ctx.state === 'waiting_user';
    const compacting = mapped.compacting === true;
    const row = ctx.started ? null : turnProvenance.opened(ctx, compacting, running);
    if (row !== null) turnStarted(ctx, row);
    supervisorTurns.started(ctx);
  }
  if (mapped.hookStarted === true) supervisorTurns.stirring(ctx);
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

type ExitCause = 'close' | 'interrupt' | 'unstarted' | 'other';

// An end someone caused (an interrupt, restart, clear, archive or close) drops a folded push with
// the idle push it rode on; a crash or any exit nobody caused pushes it on its own (§ 20).
const exitEnd = (carriesOn: boolean, cause: ExitCause) => {
  if (carriesOn) return 'carries' as const;
  return cause === 'interrupt' || cause === 'close' ? ('caused' as const) : ('crash' as const);
};

const exitReason = (code: number | null, cause: ExitCause): string => {
  if (cause === 'unstarted') return 'agent could not be started';
  return code === null ? 'agent killed' : `agent exited with ${code}`;
};

// A nudge sequence may carry on past the exit (a crash nobody caused, a step's time limit),
// keeping the session reported running; any other exit ends it. The tracker hears after the
// sequence, so a failure the sequence folded into the idle push is kept for it when the sequence
// carries on, dropped after an end someone caused, and otherwise pushed on its own.
const handleExit = async (
  ctx: Context,
  code: number | null,
  stderr: string,
  unstarted: boolean,
): Promise<void> => {
  ctx.agent = null;
  supervisorTurns.reset(ctx);
  turnProvenance.discard(ctx);
  ctx.adapter.reset();
  const other = unstarted ? 'unstarted' : 'other';
  const cause = ctx.closing ? 'close' : ctx.interrupting ? 'interrupt' : other;
  ctx.interrupting = false;
  ctx.router?.exited(ctx.session, cause === 'interrupt' || cause === 'close');
  const carriesOn = (await ctx.sequence?.exited(cause)) ?? false;
  ctx.context?.exited(ctx.session, exitEnd(carriesOn, cause));
  if (!ctx.closing && !carriesOn) {
    const why = exitReason(code, cause);
    setState(ctx, 'ended', stderr === '' ? why : `${why}: ${stderr}`);
  }
};

const ensureAgent = (ctx: Context): NonNullable<Context['agent']> => {
  if (ctx.agent !== null) return ctx.agent;
  const resume = ctx.agentSessionId === null ? {} : { resume: ctx.agentSessionId };
  const effort = ctx.effort === undefined ? {} : { effort: ctx.effort };
  const agent = ctx.spawn({ cwd: ctx.worktree, session: ctx.session, ...resume, ...effort });
  agent.onLine((line) => {
    ctx.queue = ctx.queue.then(() => handleLine(ctx, line));
  });
  agent.onExit((code) => {
    const stderr = agent.stderr();
    const unstarted = agent.started?.() === false;
    ctx.queue = ctx.queue.then(() => handleExit(ctx, code, stderr, unstarted));
  });
  ctx.agent = agent;
  return agent;
};

// One turn's input to the agent, whoever wrote it: a write delivered as it arrived, or a nudge
// sequence's step or held writes. Synchronous, so a write's log row and its delivery are never
// separated by another write's. A `/model` naming one may move to a model with another window
// (ADR 0042 § 20). For turn provenance (turn-provenance.ts): `senders`, every sender a held batch
// carries (`from` alone otherwise), and `compact`, the agent's own `flux_compact`. A turn started
// while the session is already reported running (a nudge sequence's next step) crosses no edge,
// so its `turn.started` is logged here. The agent is spawned first, so a spawn that throws leaves
// no write waiting for a turn that will never come.
const deliver = (
  ctx: Context,
  prompt: string,
  images: ImageBlock[],
  files: AttachedRecord[],
  from: SendFrom,
  starts: boolean,
  extra: { senders?: SendFrom[]; compact?: boolean; seqs?: number[] } = {},
): void => {
  const agent = ensureAgent(ctx);
  markWrite(ctx, from, starts);
  turnProvenance.wrote(ctx, extra.senders ?? [from], starts, extra.compact, extra.seqs ?? []);
  if (starts && ctx.state === 'running') turnStarted(ctx, turnProvenance.sent(ctx));
  ctx.context?.sent(ctx.session, nudgeTexts.estimate(prompt, files));
  if (/^\/model\s+\S/u.test(prompt.trim())) ctx.context?.windowCleared(ctx.session);
  agent.send(prompt, images);
  setState(ctx, 'running');
};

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

// A write is delivered as it arrives, or held while a nudge sequence runs first: logged at once
// with `deferred`, so its seq is the caller's as usual, and delivered later without a new row.
const send = async (ctx: Context, out: Outgoing): Promise<number> => {
  const { closes } = ctx;
  const { text, refs, attachments } = out;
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
  supervisorTurns.refuseWake(ctx, out.from);
  const step = out.step === undefined ? null : stepper(ctx);
  const starts = startsTurn(ctx);
  const admission = ctx.sequence?.admit(text, out.from, starts) ?? 'pass';
  const rode = admission === 'pass' ? rideOf(ctx, text, out.ride, starts) : null;
  // Entries that rode along with a write that never reached the agent go back as failed.
  try {
    return await logAndSend(ctx, out, { contents, images, step, starts, admission, rode });
  } catch (error) {
    rode?.failed();
    throw error;
  }
};

interface Prepared {
  contents: (string | null)[];
  images: ImageBlock[];
  step: ReturnType<typeof stepper> | null;
  starts: boolean;
  admission: ReturnType<ContextSequence['admit']>;
  rode: RideAlong | null;
}

// The write logged, then delivered, sent as a step or held; nothing is awaited before it is sent.
const logAndSend = async (ctx: Context, out: Outgoing, w: Prepared): Promise<number> => {
  const { text, refs, reply, attachments } = out;
  const { images, step, starts, admission, rode } = w;
  const payload = payloadOf(out, admission !== 'pass');
  const event = append(ctx, { type: 'msg.user', payload });
  const prompt = renderPrompt({ text, refs, contents: w.contents, reply, attachments });
  if (step !== null && out.step !== undefined) {
    return stepped(ctx, { text: prompt, seq: event.seq, manager: out.step.manager }, step);
  }
  if (admission === 'pass') {
    const compact = out.compact === true ? { compact: true } : {};
    const rider = rode === null ? {} : { senders: ['wake', out.from] satisfies SendFrom[] };
    const ridden = rode === null ? prompt : `${rode.text}\n\n${prompt}`;
    const agentPrompt = meter.appended(ctx, text, ridden);
    deliver(ctx, agentPrompt, images, attachments, out.from, starts, {
      ...compact,
      ...rider,
      seqs: [event.seq],
    });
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
      deliver: async (prompt, files, from, starts, senders, seqs) => {
        const { closes } = ctx;
        const images = await attachmentImages(files);
        if (ctx.closes !== closes) return false;
        const extra = {
          ...(senders === undefined ? {} : { senders }),
          ...(seqs === undefined ? {} : { seqs }),
        };
        deliver(ctx, prompt, images, files, from, starts, extra);
        return true;
      },
      closes: () => ctx.closes,
      // Only a step's time limit interrupts here: the router ends that turn as it stands.
      interrupt: (since) => {
        ctx.router?.limited(ctx.session, since);
        ctx.agent?.interrupt();
      },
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
    settle: null,
    interrupting: false,
    // Claude folds a write sent mid-turn into the running turn, and so does pi at Flux's turn
    // level: its `followUp` run goes on inside the turn that ends at `agent_settled`. opencode
    // queues it as a run, and so a turn, of its own.
    provenance: turnProvenance.fresh(options.record.harness !== 'opencode'),
    sequence: null,
  };
  ctx.sequence = sequenceOf(ctx);
  return ctx;
};

// The agent is gone on purpose (stop, archive, restart), so a session caught mid-turn is idle now,
// not running forever. A waiting write goes too, silently if idle: its waits are told (ADR 0046).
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
  turnProvenance.discard(ctx);
  ctx.router?.closed(ctx.session);
  ctx.waits?.settled(ctx.session);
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
      ride,
    ) =>
      send(ctx, {
        text,
        refs,
        commentIds,
        reply,
        attachments,
        from,
        ...(draftOf === undefined ? {} : { draftOf }),
        ...(ride === undefined ? {} : { ride }),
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
      // pi aborts in place, its process kept, so the binder forgets what was pending as well.
      supervisorTurns.interrupted(ctx);
      turnProvenance.interrupted(ctx);
      ctx.agent.interrupt();
    },
    close: () => close(ctx),
    kill: () => {
      ctx.closing = true;
      ctx.closes += 1;
      ctx.agent?.kill();
    },
    state: () => ctx.state,
    ...provenanceMethods(ctx),
    ...sequenceMethods(ctx),
  };
};

// Turn provenance (ADR 0042 § 4) as the supervisor's callers read it: the running turn's sources,
// whether a write is still waiting for a turn, whether the operator interrupted it (ADR 0049), and
// the writes in flight for a manager's read (ADR 0046).
const provenanceMethods = (
  ctx: Context,
): Pick<SessionSupervisor, 'provenance' | 'unconsumed' | 'interrupted' | 'inFlight'> => ({
  provenance: () => turnProvenance.current(ctx),
  unconsumed: () => turnProvenance.hasUnconsumed(ctx),
  interrupted: () => turnProvenance.stopped(ctx),
  inFlight: () => {
    const step = ctx.sequence?.step() ?? null;
    return { ...turnProvenance.inFlight(ctx), ...(step === null ? {} : { step }) };
  },
});

// The nudge sequence's side of the supervisor (ADR 0042 § 20); with no sequence, nothing is held
// or refused and a `flux_compact` is sent as it always was.
const sequenceMethods = (
  ctx: Context,
): Pick<
  SessionSupervisor,
  'holds' | 'holdsOperator' | 'refusal' | 'compact' | 'managerCompact' | 'resume'
> => ({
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
      compact: true,
    });
  },
  managerCompact: (text, manager) =>
    send(ctx, {
      text,
      refs: [],
      commentIds: [],
      reply: null,
      attachments: [],
      from: 'other',
      step: { manager },
    }),
  resume: async () => {
    await ctx.sequence?.resume();
  },
});
