import type {
  AgentEvent,
  AgentFeatures,
  AgentMessage,
  AgentSession,
  AgentStart,
  BackgroundWork,
  CompactResult,
  ContextSize,
  ModelUsage,
  PermissionAnswer,
} from './agent.ts';
import { AgentGoneError } from './agent-gone-error.ts';
import type { Script, Step } from './script.ts';
import type { ScriptedTurn } from './scripted-turn.ts';

interface Parts {
  readonly id: string;
  readonly script: Script;
  // Shared with the agent, so it outlives this process.
  readonly read: Set<string>;
  readonly features: AgentFeatures;
  readonly options: AgentStart;
}

type EndOfTurn = Pick<Extract<AgentEvent, { kind: 'turn-ended' }>, 'how' | 'reason'>;

export class ScriptedSession implements AgentSession {
  readonly id: string;
  readonly #parts: Parts;
  readonly #held: AgentMessage[] = [];
  readonly #background = new Map<string, BackgroundWork>();
  readonly #questions = new Map<string, (answer: PermissionAnswer) => void>();
  // Turns the agent will open by itself, once idle.
  readonly #own: (readonly Step[])[] = [];
  #used: ModelUsage[] = [];
  #size: ContextSize;
  #turn: ScriptedTurn | undefined;
  #gone = false;
  #calls = 0;

  constructor(parts: Parts) {
    this.id = parts.id;
    this.#parts = parts;
    const { compactAt: compactsAt } = parts.options;
    this.#size = { size: 0, window: 1_000_000, ...(compactsAt !== undefined && { compactsAt }) };
  }

  send(message: AgentMessage): 'given' | 'repeat' {
    this.#mustLive();
    const { id } = message;
    if (this.#parts.read.has(id) || this.#held.some((held) => held.id === id)) return 'repeat';
    this.#held.push(message);
    this.#emit({ kind: 'message', id, state: 'waiting' });
    this.#next();
    return 'given';
  }

  cancel(messageId: string): Promise<boolean> {
    return this.#call(() => {
      const at = this.#held.findIndex((held) => held.id === messageId);
      if (at === -1) return false;
      this.#held.splice(at, 1);
      this.#emit({ kind: 'message', id: messageId, state: 'dropped' });
      return true;
    });
  }

  stop(): Promise<void> {
    return this.#call(() => {
      for (const { id } of this.#held.splice(0)) {
        this.#emit({ kind: 'message', id, state: 'dropped' });
      }
      if (this.#turn) this.#close(this.#turn, { how: 'stopped' });
    });
  }

  answer(questionId: string, answer: PermissionAnswer): void {
    this.#mustLive();
    this.#questions.get(questionId)?.(answer);
  }

  setModel(model: string): Promise<void> {
    return this.#call(() => {
      this.#emit({ kind: 'model', model });
    });
  }

  setEffort(): Promise<void> {
    return this.#call(() => {});
  }

  compact(): Promise<CompactResult> {
    return this.#call(() => {
      if (this.#turn) return { ok: false, reason: 'a turn is running' };
      if (this.#size.size === 0) return { ok: false, reason: 'nothing to compact' };
      const before = this.#size.size;
      const after = Math.floor(before / 10);
      this.#compacted(before, after);
      return { ok: true, before, after };
    });
  }

  contextSize(): Promise<ContextSize> {
    return this.#call(() => this.#size);
  }

  takeUsage(): Promise<readonly ModelUsage[]> {
    return this.#call(() => this.#take());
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

  // Done at once, not a tick later. Once the process is gone it rejects instead of throwing.
  #call<T>(work: () => T): Promise<T> {
    return this.#gone ? Promise.reject(new AgentGoneError()) : Promise.resolve(work());
  }

  #emit(event: AgentEvent): void {
    this.#parts.options.onEvent(event);
  }

  #take(): readonly ModelUsage[] {
    const used = this.#used;
    this.#used = [];
    return used;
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
    const step = turn.steps.shift();
    if (!step) {
      this.#close(turn, { how: 'finished' });
      return;
    }
    await this.#do(step, turn);
    await this.#run(turn);
  }

  async #do(step: Step, turn: ScriptedTurn): Promise<void> {
    switch (step.do) {
      case 'say':
        this.#emit({ kind: 'text-part', text: step.text });
        this.#emit({ kind: 'text', text: step.text });
        return;
      case 'wait':
        await Promise.race([step.until, turn.over.promise]);
        return;
      case 'tool':
        await this.#useTool(step, turn);
        return;
      case 'background':
        this.#startBackground(step);
        return;
      case 'use':
        this.#used.push(step.usage);
        this.#size = { ...this.#size, size: this.#size.size + (step.usage.input ?? 0) };
        return;
      case 'compact':
        this.#compacted(step.before, step.after);
        return;
      case 'fail':
        this.#close(turn, { how: 'failed', reason: step.reason });
        return;
      case 'run-out':
        this.#runOut(step.resetsAt);
        this.#close(turn, { how: 'out', reason: 'the account ran out' });
        return;
      case 'crash':
        this.#exit('died', 'scripted crash');
    }
  }

  async #useTool(step: Extract<Step, { do: 'tool' }>, turn: ScriptedTurn): Promise<void> {
    const { tool, input = {} } = step;
    this.#calls += 1;
    const id = `tool-${String(this.#calls)}`;
    this.#emit({ kind: 'tool-started', id, tool, input });
    const asks = step.ask === true && this.#parts.options.permission === 'ask';
    const answer = asks ? await this.#askFor(id, { tool, input }, turn) : { allow: true as const };
    if (answer.allow && step.until) await Promise.race([step.until, turn.over.promise]);
    if (!turn.open) return;
    this.#emit({
      kind: 'tool-ended',
      id,
      output: answer.allow ? step.output : answer.reason,
      failed: !answer.allow,
    });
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
    const work = { id: step.id, description: step.id };
    this.#background.set(step.id, work);
    this.#showBackground();
    void (async () => {
      await step.until;
      // Stopped by hand, or the process is gone: nobody hears of it.
      if (this.#gone || this.#background.get(step.id) !== work) return;
      this.#background.delete(step.id);
      this.#showBackground();
      this.#own.push(step.reply);
      this.#next();
    })();
  }

  #runOut(resetsAt: number | undefined): void {
    this.#emit({ kind: 'account-out', ...(resetsAt !== undefined && { resetsAt }) });
  }

  #showBackground(): void {
    this.#emit({ kind: 'background', work: [...this.#background.values()] });
  }

  #compacted(before: number, after: number): void {
    this.#size = { ...this.#size, size: after };
    this.#emit({ kind: 'compacted', before, after });
  }

  #close(turn: ScriptedTurn, end: EndOfTurn): void {
    this.#over(turn);
    // Stopped before anybody saw it open: there is nothing to report.
    if (turn.announced) {
      this.#emit({ kind: 'turn-ended', answered: turn.answered, usage: this.#take(), ...end });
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
    this.#emit({ kind: 'exited', how, reason });
  }
}
