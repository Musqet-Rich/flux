import type { LatestTurn } from '@flux/protocol';

import type { AgentEvent } from '../agent/agent.ts';
import type { Live } from './live.ts';
import { toolTitle } from './tool-title.ts';

type OfTool = Extract<AgentEvent, { kind: 'tool-started' | 'tool-ended' }>;

// A turn that runs: what is shown of it live, and what its end will tell.
export class Turn {
  readonly id: string;
  readonly openedBy: LatestTurn['openedBy'];
  // Not known of one that another fluxd began.
  tools: number | undefined = 0;
  // The last finished piece of text.
  said = '';
  readonly #session: string;
  readonly #live: (live: Live) => void;
  // How much of the piece being written was shown.
  #shown = 0;
  readonly #running = new Map<string, { readonly name: string; readonly title: string }>();

  constructor(
    session: string,
    { id, openedBy }: Pick<LatestTurn, 'id' | 'openedBy'>,
    live: (live: Live) => void,
  ) {
    this.id = id;
    this.openedBy = openedBy;
    this.#session = session;
    this.#live = live;
  }

  // Of one that another fluxd began, only what it wrote is known. `said`: the last of that.
  takeUp(said: string): void {
    this.said = said;
    this.tools = undefined;
  }

  stream(text: string): void {
    this.#live({
      topic: 'stream',
      data: { session: this.#session, turn: this.id, at: this.#shown, text },
    });
    this.#shown += text.length;
  }

  finishPiece(text: string): void {
    this.said = text;
    this.#shown = 0;
  }

  // What a subagent does counts, and is not shown: nothing would say whose it is.
  tool(event: OfTool): void {
    if (event.kind === 'tool-started') this.tools = (this.tools ?? 0) + 1;
    if (event.within !== undefined) return;
    if (event.kind === 'tool-started') {
      this.#running.set(event.id, {
        name: event.tool,
        title: toolTitle(event.tool, event.input),
      });
      this.#show(event.id, 'running');
    } else {
      this.#show(event.id, event.failed ? 'failed' : 'done');
      this.#running.delete(event.id);
    }
  }

  // Tools that were still running will never say how they ended.
  over(): void {
    for (const id of this.#running.keys()) this.#show(id, 'failed');
    this.#running.clear();
  }

  #show(id: string, state: 'running' | 'done' | 'failed'): void {
    const tool = this.#running.get(id);
    if (tool === undefined) return;
    this.#live({
      topic: 'tool',
      data: { session: this.#session, turn: this.id, id, ...tool, state },
    });
  }
}
