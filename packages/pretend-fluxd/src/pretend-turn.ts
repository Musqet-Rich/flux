import type { QueueItem, TopicData } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import type { Reply, Step } from './pretend-reply.ts';

type Stream = TopicData['stream'];
type Tool = TopicData['tool'];

export interface TurnEvents {
  stream: (data: Stream) => void;
  tool: (data: Tool) => void;
  // A finished piece of text.
  said: (text: string) => void;
  gave: (file: Extract<Step, { do: 'give' }>) => void;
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
  // Given to it, and not read yet.
  #unread: QueueItem[] = [];
  #isStopping = false;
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

  // Not once it is told to stop.
  takesSteers(): boolean {
    return !this.#isStopping;
  }

  // While its box sleeps.
  pause(): void {
    this.#callOff();
  }

  resume(): void {
    if (this.#isStopping) return;
    this.#callOff = this.#parts.clock.after(this.#parts.pace, this.#next);
  }

  // The agent reads it when it is done with what it is doing (4-session-life, 3.3).
  steer(item: QueueItem): void {
    this.#unread.push(item);
  }

  // Gives back the steers that it has not read.
  stop(): QueueItem[] {
    this.#isStopping = true;
    this.#callOff();
    if (this.#tool) this.#parts.events.tool({ ...this.#tool, state: 'failed' });
    this.#tool = undefined;
    this.#writing = '';
    return this.#unread;
  }

  #stepOver(): void {
    this.#steps.shift();
    this.#takeIn();
  }

  #takeIn(): void {
    for (const { id, message } of this.#unread) {
      this.read.push(id);
      const text = `I have taken this in as well: “${message?.text ?? ''}”`;
      this.#steps.push({ do: 'say', text });
    }
    this.#unread = [];
  }

  readonly #next = (): void => {
    // One that came after the last step is still read in this turn (4-session-life, 3.3).
    if (this.#steps.length === 0) this.#takeIn();
    const [step] = this.#steps;
    if (step === undefined) {
      this.#parts.events.over();
      return;
    }
    if (step.do === 'tool') this.#useTool(step);
    else if (step.do === 'say') this.#say(step.text);
    else {
      this.#stepOver();
      this.#parts.events.gave(step);
    }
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
    this.#stepOver();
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
    this.#stepOver();
    events.said(text);
  }
}
