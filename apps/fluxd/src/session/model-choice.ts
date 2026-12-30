import type { OfferedModel } from '@flux/protocol';

import type { AgentSession } from '../agent/agent.ts';
import { AgentGoneError } from '../agent/agent-gone-error.ts';
import type { StartedProcess } from './agent-process.ts';
import { type ChosenModel, chosenModel } from './chosen-model.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { timeLimit, type TimeLimit } from './time-limit.ts';

export interface ModelChoiceParts {
  readonly log: SessionParts['log'];
  readonly session: SessionLog;
  // The name of the model the agent takes if nobody chose one.
  readonly ownModel: string;
  // Tells the person. Gives back whether that could be written.
  readonly tell: (text: string) => boolean;
}

type Of = 'model' | 'effort';

// In milliseconds, for all that is under way together, as a message waits for all of it. An agent
// answers at once, or something is wrong with it.
const patience = 10_000;

interface Wanted<T> {
  readonly to: T;
  // Why it is not what was chosen, for the person.
  readonly why?: string;
}

// One process of the agent.
interface Run {
  readonly session: AgentSession;
  // What it has by now.
  model: string;
  effort: string | null;
  // It went on with a history, so it was started with a size nobody could look at before.
  isUnmeasured: boolean;
  // Models that what the session holds did not fit into. Tried again once that may have changed.
  readonly full: Set<string>;
  // What the agent did not take, though it does not say that it lacks it.
  readonly refused: Set<string>;
  // It was asked for a change and has yet to answer. Until then it is asked for no other.
  isLate: boolean;
}

// Keeps the agent of one session on the model and effort that were chosen, for the session or as
// the default (4-session-life, 3.8). What this box or its account does not have stops nothing: the
// session goes on with what it can have, and says so once.
export class ModelChoice {
  readonly #parts: ModelChoiceParts;
  #run: Run | undefined;
  // One at a time.
  #doing: Promise<void> | undefined;
  // How many are under way or wait for their turn.
  #count = 0;
  // For all of these together.
  #limit: TimeLimit | undefined;
  // What the person was told last of each.
  readonly #told = new Map<Of, string>();

  constructor(parts: ModelChoiceParts) {
    this.#parts = parts;
  }

  // To be called as soon as a process is ready, with what it was started with.
  started({ session, chosen: { model, effort }, isNew }: StartedProcess): void {
    this.#run = {
      session,
      model: model ?? this.#parts.ownModel,
      effort,
      isUnmeasured: !isNew,
      full: new Set(),
      refused: new Set(),
      isLate: false,
    };
  }

  // What the session holds may have become less.
  mayFit(): void {
    this.#run?.full.clear();
  }

  // Whether what the session holds is too much for the one that was chosen.
  get isTooLarge(): boolean {
    const run = this.#run;
    return run?.full.has(this.#chosen().model ?? this.#parts.ownModel) === true;
  }

  // Changes what is due, the effort only if `isBetween` turns, or before the message of one is
  // given. Nothing if nothing is. What it gives back never rejects.
  apply(session: AgentSession | undefined, isBetween: boolean): Promise<void> | undefined {
    const run = this.#run;
    if (!run || run.session !== session) return this.#doing;
    if (!this.#doing && !this.#isDue(run, isBetween)) return undefined;
    const before = this.#doing;
    this.#count += 1;
    this.#limit ??= timeLimit(patience);
    const limit = this.#limit;
    this.#doing = (async (): Promise<void> => {
      await before;
      await this.#change(run, isBetween, limit);
      this.#count -= 1;
      if (this.#count > 0) return;
      limit.clear();
      this.#limit = undefined;
      this.#doing = undefined;
    })();
    return this.#doing;
  }

  #isDue(run: Run, isBetween: boolean): boolean {
    const [model, effort] = [this.#model(run), this.#effort(run)];
    return (
      run.isUnmeasured ||
      model.to !== run.model ||
      model.why !== this.#told.get('model') ||
      (isBetween && (effort.to !== run.effort || effort.why !== this.#told.get('effort')))
    );
  }

  async #change(run: Run, isBetween: boolean, limit: TimeLimit): Promise<void> {
    if (run.isUnmeasured && !run.isLate) await this.#measure(run, limit);
    await this.#setModel(run, limit);
    if (isBetween) await this.#setEffort(run, limit);
  }

  // It was started with the new model at once. If that is not the one that wrote its history, it
  // goes back to that one first, so that there is one to stay with if the history does not fit.
  async #measure(run: Run, limit: TimeLimit): Promise<void> {
    run.isUnmeasured = false;
    // By its full name.
    const answered = this.#parts.session.state()?.answered?.model;
    const { models } = run.session.offers;
    const to = models.find(({ id }) => id === this.#model(run).to);
    const last = models.find(({ runs }) => runs === answered);
    if (answered === undefined || !last || !to || to.runs === answered) return;
    await this.#try(run, limit, `model ${last.id}`, async () => {
      if ((await run.session.setModel(last.id)) === 'set') run.model = last.id;
    });
  }

  async #setModel(run: Run, limit: TimeLimit): Promise<void> {
    if (run.isLate) return;
    const { to, why } = this.#model(run);
    if (to === run.model) {
      this.#tell(run, 'model', why);
      return;
    }
    const isTried = await this.#try(run, limit, `model ${to}`, async () => {
      if ((await run.session.setModel(to)) === 'set') run.model = to;
      else run.full.add(to);
    });
    // Either it has that one now, or that one is not wanted any more.
    if (isTried) await this.#setModel(run, limit);
  }

  async #setEffort(run: Run, limit: TimeLimit): Promise<void> {
    if (run.isLate) return;
    const { to, why } = this.#effort(run);
    if (to === run.effort) {
      this.#tell(run, 'effort', why);
      return;
    }
    const isTried = await this.#try(run, limit, `effort ${String(to)}`, async () => {
      await run.session.setEffort(to);
      run.effort = to;
    });
    if (isTried) await this.#setEffort(run, limit);
  }

  // Gives back whether the process is there to go on with, and has answered. No turn waits longer.
  async #try(
    run: Run,
    limit: TimeLimit,
    what: `${Of} ${string}`,
    change: () => Promise<void>,
  ): Promise<boolean> {
    const changing = change();
    try {
      if (!(await limit.holds(changing))) {
        run.isLate = true;
        const of: Of = what.startsWith('model') ? 'model' : 'effort';
        const why = `The agent has not answered to the change of its ${of}, so this session goes on with the one it had. The change holds as soon as the agent answers.`;
        this.#tell(run, of, why);
        void this.#catchUp(run, what, changing);
        return false;
      }
    } catch (error) {
      if (error instanceof AgentGoneError) return false;
      run.refused.add(what);
    }
    return this.#run === run;
  }

  // Something else may be wanted by the time it answers.
  async #catchUp(run: Run, what: string, changing: Promise<void>): Promise<void> {
    try {
      await changing;
    } catch (error) {
      if (error instanceof AgentGoneError) return;
      run.refused.add(what);
    }
    run.isLate = false;
    await this.apply(run.session, false);
  }

  #chosen(): ChosenModel {
    return chosenModel(this.#parts.log, this.#parts.session);
  }

  #model({ session, model: has, full, refused }: Run): Wanted<string> {
    const { ownModel } = this.#parts;
    const { model } = this.#chosen();
    const id = model ?? ownModel;
    const { models } = session.offers;
    // Asked for one that it does not list, a running agent sends a request to find out, and somebody
    // pays for that. At its start it takes any.
    if (models.length === 0 && id !== ownModel && id !== has) {
      const why = `The agent on this box does not say which models it has, so "${id}" holds from its next start.`;
      return { to: has, why };
    }
    const isThere =
      id === ownModel ||
      ((models.length === 0 || models.some((one) => one.id === id)) && !refused.has(`model ${id}`));
    const to = isThere ? id : ownModel;
    const lacks = `The agent on this box does not have the model "${id}", so this session runs on the agent's own.`;
    if (full.has(to)) {
      const why = `What this session holds is too much for the model "${to}", so it stays on the one it had. Flux tries again after each turn and once the context was compacted.`;
      return { to: has, why };
    }
    // Its own could not be set either, so there is none left to change to.
    if (refused.has(`model ${to}`)) return { to: has, why: `The agent did not take "${to}".` };
    return { to, ...(!isThere && { why: lacks }) };
  }

  #effort({ session, model: has, effort: hasEffort, refused }: Run): Wanted<string | null> {
    const { effort } = this.#chosen();
    if (refused.has('effort null')) return { to: hasEffort };
    const model: OfferedModel | undefined = session.offers.models.find(({ id }) => id === has);
    const isThere = effort === null || !model || model.efforts.includes(effort);
    if (isThere && !refused.has(`effort ${String(effort)}`)) return { to: effort };
    const why = `The model of this session does not have the effort "${String(effort)}", so it runs with its own.`;
    return { to: null, why };
  }

  // Once for each trouble, and again only after it was gone or became another one.
  #tell(run: Run, of: Of, why: string | undefined): void {
    if (this.#run !== run || this.#told.get(of) === why) return;
    if (why === undefined) this.#told.delete(of);
    else if (this.#parts.tell(why)) this.#told.set(of, why);
  }
}
