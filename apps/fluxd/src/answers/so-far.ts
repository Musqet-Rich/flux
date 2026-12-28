import type { TopicData } from '@flux/protocol';

import type { Shown } from '../log/shown.ts';
import type { Live } from '../session/live.ts';

type Tool = TopicData['tool'];

// Letters of one frame. Even if each needs six bytes in JSON, it fits.
const mostLetters = 65_536;

interface Piece {
  turn: string;
  text: string;
}

const inFrames = (session: string, { turn, text }: Piece): Live[] =>
  Array.from({ length: Math.ceil(text.length / mostLetters) }, (_, part) => {
    const at = part * mostLetters;
    return {
      topic: 'stream',
      data: { session, turn, at, text: text.slice(at, at + mostLetters) },
    };
  });

// What is under way in the sessions that run here, for an app that opens one in the middle of a
// turn (2-messages-versions, 2.3): the tools that are running, and the piece being written.
export class SoFar {
  readonly #pieces = new Map<string, Piece>();
  readonly #tools = new Map<string, Map<string, Tool>>();

  shown(live: Live): void {
    if (live.topic === 'stream') {
      const { session, turn, at, text } = live.data;
      const before = this.#pieces.get(session)?.text.slice(0, at) ?? '';
      this.#pieces.set(session, { turn, text: before + text });
    } else if (live.topic === 'tool') {
      this.#tool(live.data);
    }
  }

  // A finished piece is an entry, and so is the end of a turn.
  written({ kind, session }: Pick<Shown, 'kind' | 'session'>): void {
    if (session === undefined) return;
    if (kind === 'msg.agent' || kind === 'turn.ended') this.#pieces.delete(session);
  }

  of(session: string): Live[] {
    const tools = [...(this.#tools.get(session)?.values() ?? [])];
    const piece = this.#pieces.get(session);
    return [
      ...tools.map((data): Live => ({ topic: 'tool', data })),
      ...(piece === undefined ? [] : inFrames(session, piece)),
    ];
  }

  #tool(tool: Tool): void {
    const running = this.#tools.get(tool.session) ?? new Map<string, Tool>();
    if (tool.state === 'running') running.set(tool.id, tool);
    else running.delete(tool.id);
    if (running.size === 0) this.#tools.delete(tool.session);
    else this.#tools.set(tool.session, running);
  }
}
