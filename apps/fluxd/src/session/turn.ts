import type { LatestTurn } from '@flux/protocol';

import type { AgentEvent } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import { reportsRead } from './reports-read.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { toolTitle } from './tool-title.ts';

type Told = Pick<SessionParts, 'live' | 'details'>;
type OfTool = Extract<AgentEvent, { kind: 'tool-started' | 'tool-ended' }>;

// A turn that runs: what is shown of it live, and what its end will tell.
export class Turn {
  readonly id: string;
  readonly openedBy: LatestTurn['openedBy'];
  // Not known of one that another fluxd began.
  tools: number | undefined = 0;
  // By its full name, once it has answered.
  model: string | undefined;
  // The last finished piece of text.
  said = '';
  // The reports that its agent has read by a tool. They count as given once it has finished.
  readonly reportsRead = new Set<string>();
  readonly #session: string;
  readonly #told: Told;
  // How much of the piece being written was shown.
  #shown = 0;
  readonly #running = new Map<string, { readonly name: string; readonly title: string }>();

  constructor(
    session: string,
    { id, openedBy }: Pick<LatestTurn, 'id' | 'openedBy'>,
    { live, details }: Told,
  ) {
    this.id = id;
    this.openedBy = openedBy;
    this.#session = session;
    this.#told = { live, details };
  }

  // Of one that another fluxd began, only what it wrote is known. `said`: the last of that.
  takeUp(said: string): void {
    this.said = said;
    this.tools = undefined;
  }

  stream(text: string): void {
    this.#told.live({
      topic: 'stream',
      data: { session: this.#session, turn: this.id, at: this.#shown, text },
    });
    this.#shown += text.length;
  }

  finishPiece(text: string): void {
    this.said = text;
    this.#shown = 0;
  }

  // What a subagent does counts and is kept, and is not shown: nothing would say whose it is.
  tool(event: OfTool): void {
    if (event.kind === 'tool-started') this.#started(event);
    else this.#ended(event);
  }

  // For the write that ends it as finished.
  reportsGiven(log: SessionLog): Draft[] {
    return reportsRead(log, this.id, this.reportsRead);
  }

  // Tools that were still running will never say how they ended.
  over(): void {
    for (const id of this.#running.keys()) this.#show(id, 'failed');
    this.#running.clear();
    this.#told.details.over(this.id);
  }

  #started({ id, tool: name, input, within }: OfTool & { kind: 'tool-started' }): void {
    this.tools = (this.tools ?? 0) + 1;
    const title = toolTitle(name, input);
    this.#told.details.started({ session: this.#session, turn: this.id, id, name, title, input });
    if (within !== undefined) return;
    this.#running.set(id, { name, title });
    this.#show(id, 'running');
  }

  #ended({ id, failed }: OfTool & { kind: 'tool-ended' }): void {
    this.#show(id, failed ? 'failed' : 'done');
    this.#running.delete(id);
  }

  #show(id: string, state: 'running' | 'done' | 'failed'): void {
    const tool = this.#running.get(id);
    if (tool === undefined) return;
    this.#told.live({
      topic: 'tool',
      data: { session: this.#session, turn: this.id, id, ...tool, state },
    });
  }
}
