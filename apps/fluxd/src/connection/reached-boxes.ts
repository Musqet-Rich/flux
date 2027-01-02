import type { Ask, Line } from '../log/asking.ts';
import type { MemberLine } from './member-line.ts';

export interface ReachedBoxesOptions {
  // A box can be asked now.
  readonly met: (box: string) => void;
  // It cannot any more, and what it was asked has no answer.
  readonly left: (box: string) => void;
}

interface Reached {
  // Questions go over this one.
  readonly line: MemberLine;
  // Without an answer yet, by their ids.
  readonly asked: Map<string, Ask>;
}

// The boxes that copy with this one, and the lines to them. There can be two to one box for a moment.
// Then it is asked over one of them, and heard on both.
export class ReachedBoxes implements Line {
  readonly #options: ReachedBoxesOptions;
  readonly #boxes = new Map<string, Reached>();
  readonly #lines = new Set<MemberLine>();

  constructor(options: ReachedBoxesOptions) {
    this.#options = options;
  }

  get size(): number {
    return this.#boxes.size;
  }

  has(box: string): boolean {
    return this.#boxes.has(box);
  }

  // Whether it has agreed to copy on this line.
  isOn(line: MemberLine): boolean {
    return this.#lines.has(line);
  }

  add(line: MemberLine): void {
    this.#lines.add(line);
    if (!this.has(line.id)) this.#reach(line);
  }

  // What was asked on it is asked again on the other line, or on the next one.
  remove(line: MemberLine): void {
    this.#lines.delete(line);
    if (this.#boxes.get(line.id)?.line !== line) return;
    this.#boxes.delete(line.id);
    try {
      this.#options.left(line.id);
    } finally {
      const other = [...this.#lines].find(({ id }) => id === line.id);
      if (other) this.#reach(other);
    }
  }

  ask(box: string, ask: Ask): void {
    const reached = this.#boxes.get(box);
    if (reached === undefined) return;
    const id = crypto.randomUUID();
    reached.asked.set(id, ask);
    reached.line.send({ type: 'req', id, ...ask });
  }

  tell(box: string, entries: string[]): void {
    this.#boxes.get(box)?.line.send({ type: 'live', topic: 'entries', data: { entries } });
  }

  // What this is the answer to, once. Nothing if it was not asked on this line.
  answerTo(line: MemberLine, id: string): Ask | undefined {
    const reached = this.#boxes.get(line.id);
    if (reached?.line !== line) return undefined;
    const ask = reached.asked.get(id);
    reached.asked.delete(id);
    return ask;
  }

  #reach(line: MemberLine): void {
    this.#boxes.set(line.id, { line, asked: new Map() });
    this.#options.met(line.id);
  }
}
