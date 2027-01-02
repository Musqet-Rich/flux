import type { Requests, ToolDetail, TopicData } from '@flux/protocol';

import { pieceOf } from './piece-of.ts';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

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
    turn,
  }: Requests['detail.get']['params']): ReturnType<typeof pieceOf> | undefined {
    if (sort !== 'tools') return this.#call(id, from, turn);
    const list = this.#list(id);
    return list === undefined ? undefined : pieceOf(bytes(list), from);
  }

  #list(turn: string): string | undefined {
    const tools = this.#turns.get(turn);
    return tools && JSON.stringify([...tools.values()]);
  }

  // Without its turn, the newest with this id.
  #call(id: string, from: number, turn?: string): ReturnType<typeof pieceOf> | undefined {
    const tool =
      turn === undefined
        ? [...this.#turns.values()].findLast((tools) => tools.has(id))?.get(id)
        : this.#turns.get(turn)?.get(id);
    if (tool === undefined) return undefined;
    const { title, state } = tool;
    const output = {
      running: '',
      done: `\n\nThis is what ${title} gave.`,
      failed: '\n\nIt was stopped.',
    };
    const input = `command: ${title}`;
    return { ...pieceOf(bytes(`${input}${output[state]}`), from), given: bytes(input).length };
  }
}
