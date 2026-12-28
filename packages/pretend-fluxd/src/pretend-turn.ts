import type { TopicData } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import type { Reply, Step } from './pretend-reply.ts';

type Stream = TopicData['stream'];
type Tool = TopicData['tool'];

export interface TurnEvents {
  stream: (data: Stream) => void;
  tool: (data: Tool) => void;
  // A finished piece of text.
  said: (text: string) => void;
  over: () => void;
}

interface TurnParts {
  session: string;
  id: string;
  reply: Reply;
  clock: Clock;
  // Milliseconds between two things that happen.
  pace: number;
  events: TurnEvents;
}

const chunk = 12;

// One turn of the pretend agent, from its first step to its last.
export class PretendTurn {
  readonly id: string;
  // The ids of the messages it has read.
  readonly read: string[] = [];
  tools = 0;
  readonly #parts: TurnParts;
  #steps: Step[];
  #writing = '';
  #tool: Tool | undefined;
  #callOff: () => void;

  constructor(parts: TurnParts) {
    this.id = parts.id;
    this.#parts = parts;
    this.#steps = [...parts.reply.steps];
    this.#callOff = parts.clock.after(parts.pace, this.#next);
  }

  // What an app that opens the session now has missed.
  sofar(): { stream?: Stream; tool?: Tool } {
    const { session } = this.#parts;
    return {
      ...(this.#writing === ''
        ? {}
        : { stream: { session, turn: this.id, at: 0, text: this.#writing } }),
      ...(this.#tool === undefined ? {} : { tool: this.#tool }),
    };
  }

  steer(id: string, text: string): void {
    this.read.push(id);
    this.#steps.push({ do: 'say', text: `I have taken this in as well: “${text}”` });
  }

  // While its box sleeps.
  pause(): void {
    this.#callOff();
  }

  resume(): void {
    this.#callOff = this.#parts.clock.after(this.#parts.pace, this.#next);
  }

  stop(): void {
    this.#callOff();
    if (this.#tool) this.#parts.events.tool({ ...this.#tool, state: 'failed' });
  }

  readonly #next = (): void => {
    const [step] = this.#steps;
    if (step === undefined) {
      this.#parts.events.over();
      return;
    }
    if (step.do === 'tool') this.#useTool(step);
    else this.#say(step.text);
    this.resume();
  };

  #useTool({ name, title }: Extract<Step, { do: 'tool' }>): void {
    const { session, events } = this.#parts;
    if (this.#tool === undefined) {
      this.tools += 1;
      const id = `${this.id}-tool-${String(this.tools)}`;
      this.#tool = { session, turn: this.id, id, name, title, state: 'running' };
      events.tool(this.#tool);
      return;
    }
    events.tool({ ...this.#tool, state: 'done' });
    this.#tool = undefined;
    this.#steps.shift();
  }

  #say(text: string): void {
    const { session, events } = this.#parts;
    const at = this.#writing.length;
    if (at < text.length) {
      const piece = text.slice(at, at + chunk);
      this.#writing += piece;
      events.stream({ session, turn: this.id, at, text: piece });
      return;
    }
    this.#writing = '';
    this.#steps.shift();
    events.said(text);
  }
}
