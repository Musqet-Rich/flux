import type {
  AgentEvent,
  AgentMessage,
  AgentOffers,
  AgentSession,
  BackgroundWork,
  CompactResult,
  ContextSize,
  ModelUsage,
  PermissionAnswer,
  TurnEnd,
} from './agent.ts';
import { AgentGoneError } from './agent-gone-error.ts';
import type { Step } from './script.ts';
import { type ScriptedMeter, scriptedMeter } from './scripted-meter.ts';
import type { ScriptedParts } from './scripted-parts.ts';
import type { ScriptedTurn } from './scripted-turn.ts';

export class ScriptedSession implements AgentSession {
  readonly id: string;
  readonly offers: AgentOffers;
  readonly #parts: ScriptedParts;
  readonly #held: AgentMessage[] = [];
  readonly #dropped = new Set<string>();
  readonly #background = new Map<string, BackgroundWork>();
  readonly #questions = new Map<string, (answer: PermissionAnswer) => void>();
  // Turns the agent will open by itself, once idle.
  readonly #own: (readonly Step[])[] = [];
  readonly #meter: ScriptedMeter;
  #turn: ScriptedTurn | undefined;
  // A compaction that was asked for, until it is stopped or the process is gone.
  #compacting: PromiseWithResolvers<string> | undefined;
  #gone = false;
  #calls = 0;

  constructor(parts: ScriptedParts) {
    this.id = parts.id;
    this.offers = parts.offers;
    this.#parts = parts;
    const compactsAt = parts.features.compact ? parts.start.compactAt : undefined;
    this.#meter = scriptedMeter(parts.held, compactsAt, parts.options.compactsAtMost);
  }

  send(message: AgentMessage): 'given' | 'repeat' | 'resume-first' {
    this.#mustLive();
    const { id } = message;
    if (this.#parts.read.has(id) || this.#held.some((held) => held.id === id)) return 'repeat';
    if (this.#dropped.has(id)) return 'resume-first';
    this.#held.push(message);
    this.#emit({ kind: 'message', id, state: 'waiting' });
    this.#next();
    return 'given';
  }

  cancel(messageId: string): Promise<boolean> {
    return this.#call(() => this.#drop(messageId));
  }

  async stop(): Promise<void> {
    const turn = await this.#call(() => {
      for (const id of this.#held.map((held) => held.id)) this.#drop(id);
      this.#compacting?.resolve('it was stopped');
      const open = this.#turn;
      if (open && !this.#parts.options.stop) this.#close(open, { how: 'stopped' });
      return open;
    });
    if (turn?.open !== true || !this.#parts.options.stop) return;
    // The turn goes on meanwhile, and may end by itself or with the process.
    const end = await Promise.race([this.#parts.options.stop(), turn.over.promise]);
    if (!turn.open) return;
    if (end === 'killed') this.#exit('died', 'it did not stop');
    else this.#close(turn, { how: 'stopped' });
  }

  answer(questionId: string, answer: PermissionAnswer): void {
    this.#mustLive();
    this.#questions.get(questionId)?.(answer);
  }

  setModel(model: string): Promise<'set'> {
    return this.#call(() => {
      this.#emit({ kind: 'model', model });
      return 'set';
    });
  }

  setEffort(): Promise<void> {
    return this.#call(() => {});
  }

  async compact(keep: string): Promise<CompactResult> {
    const { features, options } = this.#parts;
    const before = await this.#call(() => this.#meter.size().size);
    if (!features.compact) return { ok: false, reason: 'it cannot compact' };
    if (this.#turn) return { ok: false, reason: 'a turn is running', isBusy: true };
    if (before === 0) return { ok: false, reason: 'nothing to compact' };
    const compacting = Promise.withResolvers<string>();
    this.#compacting = compacting;
    const doing = options.compact?.(before, keep) ?? Math.floor(before / 10);
    const after = await Promise.race([doing, compacting.promise]);
    this.#compacting = undefined;
    if (typeof after === 'string') return { ok: false, reason: after };
    this.#compacted(before, after);
    return { ok: true, before, after };
  }

  contextSize(): Promise<ContextSize> {
    return this.#call(() => this.#meter.size());
  }

  takeUsage(): Promise<readonly ModelUsage[]> {
    return this.#call(() => this.#meter.takeUsage());
  }

  stopBackground(workId: string): Promise<void> {
    return this.#call(() => {
      if (this.#background.delete(workId)) this.#showBackground();
    });
  }

  end(): Promise<void> {
    if (!this.#gone) this.#exit('ended', 'asked to end');
    return Promise.resolve();
  }

  #mustLive(): void {
    if (this.#gone) throw new AgentGoneError();
  }

  // Done at once. Once the process is gone it rejects instead of throwing.
  #call<T>(work: () => T): Promise<T> {
    return this.#gone ? Promise.reject(new AgentGoneError()) : Promise.resolve(work());
  }

  #emit(event: AgentEvent): void {
    this.#parts.start.onEvent(event);
  }

  #drop(id: string): boolean {
    const at = this.#held.findIndex((held) => held.id === id);
    if (at === -1) return false;
    this.#held.splice(at, 1);
    this.#dropped.add(id);
    this.#emit({ kind: 'message', id, state: 'dropped' });
    return true;
  }

  // Opens the next turn if none is open: everything held goes into one, as with a real agent.
  #next(): void {
    if (this.#turn || this.#gone) return;
    const own = this.#held.length === 0 ? this.#own.shift() : undefined;
    if (this.#held.length === 0 && !own) return;
    const turn: ScriptedTurn = {
      answered: [],
      steps: [...(own ?? [])],
      over: Promise.withResolvers(),
      open: true,
      announced: false,
      own: own !== undefined,
    };
    this.#turn = turn;
    // Later than `send`, which must have returned before the turn is seen.
    queueMicrotask(() => {
      if (!turn.open) return;
      turn.announced = true;
      this.#emit({ kind: 'turn-opened', by: own ? 'agent' : 'message' });
      this.#read(turn);
      void this.#run(turn);
    });
  }

  #read(turn: ScriptedTurn): void {
    const messages = this.#held.splice(0);
    for (const { id } of messages) {
      this.#parts.read.add(id);
      turn.answered.push(id);
      this.#emit({ kind: 'message', id, state: 'read' });
    }
    if (messages.length > 0) turn.steps.push(...this.#parts.script(messages));
  }

  async #run(turn: ScriptedTurn): Promise<void> {
    if (!turn.open) return;
    if (turn.steps.length === 0) turn.steps.push(...this.#asked());
    const step = turn.steps.shift();
    if (!step) {
      this.#close(turn, { how: 'finished' });
      return;
    }
    try {
      await this.#do(step, turn);
    } catch (error) {
      if (turn.open) this.#close(turn, { how: 'failed', why: 'other', reason: String(error) });
    }
    await this.#run(turn);
  }

  // Asked again each time that it has nothing more to do, as with a real agent.
  #asked(): readonly Step[] {
    const { options, start } = this.#parts;
    const words = options.whenAsked && start.atEnd?.();
    return words === undefined ? [] : (options.whenAsked?.(words) ?? []);
  }

  async #do(step: Step, turn: ScriptedTurn): Promise<void> {
    switch (step.do) {
      case 'say':
        this.#emit({ kind: 'text-part', text: step.text });
        this.#emit({ kind: 'text', text: step.text });
        return;
      case 'answer-as':
        this.#emit({ kind: 'answering', model: step.model });
        return;
      case 'wait':
        await Promise.race([step.until, turn.over.promise]);
        return;
      case 'tool':
        await this.#useTool(step, turn);
        return;
      case 'call':
        await this.#callTool(step, turn);
        return;
      case 'background':
        this.#startBackground(step);
        return;
      case 'publish':
        this.#emit({ kind: 'published', address: step.address, again: step.again ?? false });
        return;
      case 'use':
        this.#meter.use(step);
        return;
      case 'compact':
        if (this.#parts.features.compact) this.#compacted(step.before, step.after);
        return;
      case 'end-turn':
        this.#close(turn, step.as);
        return;
      case 'crash':
        if (step.unsaved === true) for (const id of turn.answered) this.#parts.read.delete(id);
        this.#exit('died', 'scripted crash');
    }
  }

  async #useTool(step: Extract<Step, { do: 'tool' }>, turn: ScriptedTurn): Promise<void> {
    const { tool, input = {} } = step;
    this.#calls += 1;
    const id = `tool-${String(this.#calls)}`;
    this.#emit({ kind: 'tool-started', id, tool, input });
    const asks =
      step.ask === true &&
      this.#parts.features.permissionQuestions &&
      this.#parts.start.permission === 'ask';
    const answer = asks ? await this.#askFor(id, { tool, input }, turn) : { allow: true as const };
    if (answer.allow && step.until) await Promise.race([step.until, turn.over.promise]);
    if (!turn.open) return;
    if (answer.allow) this.#meter.changed(step.files);
    this.#emit({
      kind: 'tool-ended',
      id,
      output: answer.allow ? step.output : answer.reason,
      failed: !answer.allow,
    });
    if (this.#parts.features.steer) this.#read(turn);
  }

  async #callTool(step: Extract<Step, { do: 'call' }>, turn: ScriptedTurn): Promise<void> {
    const { tool, input = {} } = step;
    this.#calls += 1;
    const id = `tool-${String(this.#calls)}`;
    this.#emit({ kind: 'tool-started', id, tool, input });
    const answer = await this.#parts.start.tools?.call(tool, input, false, id);
    if (!turn.open) return;
    const { text: output, failed } = answer ?? { text: 'no such tool', failed: true };
    this.#emit({ kind: 'tool-ended', id, output, failed });
    if (this.#parts.features.steer) this.#read(turn);
  }

  async #askFor(
    id: string,
    asked: { readonly tool: string; readonly input: unknown },
    turn: ScriptedTurn,
  ): Promise<PermissionAnswer> {
    const { promise, resolve } = Promise.withResolvers<PermissionAnswer>();
    this.#questions.set(id, resolve);
    this.#emit({ kind: 'permission-asked', id, ...asked });
    const answer = await Promise.race([promise, turn.over.promise]);
    this.#questions.delete(id);
    return answer ?? { allow: false, reason: 'the turn was stopped' };
  }

  #startBackground(step: Extract<Step, { do: 'background' }>): void {
    const { id, sort } = step;
    const work = { id, description: id, ...(sort !== undefined && { sort }) };
    this.#background.set(step.id, work);
    this.#showBackground();
    void (async () => {
      // Work that failed has ended too.
      await Promise.allSettled([step.until]);
      // Stopped by hand, or the process is gone: nobody hears of it.
      if (this.#gone || this.#background.get(step.id) !== work) return;
      this.#background.delete(step.id);
      this.#showBackground();
      this.#own.push(step.reply);
      this.#next();
    })();
  }

  #showBackground(): void {
    this.#emit({ kind: 'background', work: [...this.#background.values()] });
  }

  #compacted(before: number, after: number): void {
    this.#meter.compactTo(after);
    this.#emit({ kind: 'compacted', before, after });
  }

  #close(turn: ScriptedTurn, end: TurnEnd): void {
    this.#over(turn);
    // Stopped before anybody saw it open: there is nothing to report.
    if (turn.announced) {
      const { answered } = turn;
      this.#emit({ kind: 'turn-ended', answered, ...this.#meter.takeTurn(), ...end });
    } else if (turn.own) {
      // What it was about to tell is kept, as a real agent keeps the notice.
      this.#own.unshift(turn.steps);
    }
    this.#next();
  }

  #over(turn: ScriptedTurn): void {
    turn.open = false;
    turn.over.resolve();
    this.#turn = undefined;
  }

  #exit(how: 'ended' | 'died', reason: string): void {
    this.#gone = true;
    if (this.#turn) this.#over(this.#turn);
    this.#parts.gone();
    this.#emit({ kind: 'exited', how, reason });
    this.#compacting?.reject(new AgentGoneError());
  }
}
