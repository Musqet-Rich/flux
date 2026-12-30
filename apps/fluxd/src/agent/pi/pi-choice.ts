import type { AgentOffers, AgentStart } from '../agent.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';
import type { GivenLine } from './given-line.ts';
import { must } from './must.ts';
import { type PiModel, piModels } from './pi-models.ts';
import type { PiRequests } from './pi-requests.ts';
import type { PiStream } from './pi-stream.ts';

type Own = Extract<GivenLine, { line: 'own' }>;

// The model and the effort of a running Pi. What is asked for here holds for this process and its
// history only: these requests leave the settings of the person as they are.
export class PiChoice {
  readonly #ask: PiRequests['ask'];
  readonly #stream: PiStream;
  #models: readonly PiModel[] = [];
  #own: Own = { line: 'own', model: '', effort: 'off' };
  // What it is to have with whatever model. `null` is its own.
  #effort: string | null = null;

  constructor(ask: PiRequests['ask'], stream: PiStream) {
    this.#ask = ask;
    this.#stream = stream;
  }

  get offers(): AgentOffers {
    return { models: piModels.offered(this.#models, this.#own.model) };
  }

  // Asks what it has, and sets what the session is to begin with. `before`: what Pi itself chose when
  // the session began, which it does not tell again later. Left out, that is now. Gives it back.
  async begin({ model, effort }: Pick<AgentStart, 'model' | 'effort'>, before?: Own): Promise<Own> {
    const state = await this.#ask('get_state', {}, must);
    this.#models = await this.#ask('get_available_models', {}, (answer) =>
      piModels.readAll(must(answer)),
    );
    const level = String(state['thinkingLevel']);
    this.#stream.level = level;
    const has = piModels.read(state['model'])?.id ?? '';
    this.#own = before ?? { line: 'own', model: has, effort: level };
    if (has !== '') this.#stream.uses(has);
    this.#effort = effort ?? null;
    const to = this.#named(model);
    // It goes on with the one it has, and whoever started it sees by the list that it has no other.
    if (this.#find(to)) await this.#change(to);
    await this.#applyEffort();
    return this.#own;
  }

  async setModel(model: string, size: () => Promise<number>): Promise<'set' | 'too-large'> {
    const id = this.#named(model);
    if (id === this.#stream.model) return 'set';
    const window = this.#find(id)?.window;
    if (window !== undefined && (await size()) >= window) return 'too-large';
    await this.#change(id);
    return 'set';
  }

  async setEffort(effort: string | null): Promise<void> {
    if (effort !== null && !this.#has(effort)) {
      throw new AgentRefusedError(`the model has no effort ${effort}`);
    }
    this.#effort = effort;
    await this.#applyEffort();
  }

  #named(model: string): string {
    return model === piModels.own ? this.#own.model : model;
  }

  #find(id: string): PiModel | undefined {
    return this.#models.find((one) => one.id === id);
  }

  #has(effort: string): boolean {
    return this.#find(this.#stream.model)?.efforts.includes(effort) === true;
  }

  async #change(id: string): Promise<void> {
    if (id === this.#stream.model) return;
    await this.#ask('set_model', piModels.parts(id), (answer) => {
      must(answer);
      this.#stream.uses(id);
    });
    await this.#applyEffort();
  }

  // Pi would take one that the model does not have for the nearest that it has.
  async #applyEffort(): Promise<void> {
    const level = this.#effort ?? this.#own.effort;
    if (level === this.#stream.level || !this.#has(level)) return;
    await this.#ask('set_thinking_level', { level }, must);
  }
}
