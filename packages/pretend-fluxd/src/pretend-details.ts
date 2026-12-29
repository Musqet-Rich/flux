import type { Requests, ToolDetail, TopicData } from '@flux/protocol';

import { pieceOf } from './piece-of.ts';

// The tools of the turns that ran here, for whoever opens one later (1-log, 2.1). Those of the
// sessions it began with are only counted, as on a box that no longer has them.
export class PretendDetails {
  readonly #turns = new Map<string, Map<string, ToolDetail>>();

  tool({ turn, id, name, title, state }: TopicData['tool']): void {
    const tools = this.#turns.get(turn) ?? new Map<string, ToolDetail>();
    this.#turns.set(turn, tools.set(id, { id, name, title, state }));
  }

  piece({
    sort,
    id,
    from,
  }: Requests['detail.get']['params']): ReturnType<typeof pieceOf> | undefined {
    const text = sort === 'tools' ? this.#list(id) : this.#text(id);
    return text === undefined ? undefined : pieceOf(new TextEncoder().encode(text), from);
  }

  #list(turn: string): string | undefined {
    const tools = this.#turns.get(turn);
    return tools && JSON.stringify([...tools.values()]);
  }

  #text(id: string): string | undefined {
    const tool = [...this.#turns.values()].map((tools) => tools.get(id)).find(Boolean);
    if (tool === undefined) return undefined;
    const { title, state } = tool;
    const output = {
      running: '',
      done: `\n\nThis is what ${title} gave.`,
      failed: '\n\nIt was stopped.',
    };
    return `command: ${title}${output[state]}`;
  }
}
