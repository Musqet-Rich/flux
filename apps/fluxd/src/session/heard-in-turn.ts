import type { AgentEvent, BackgroundWork } from '../agent/agent.ts';
import type { LeftRunning } from './left-running.ts';
import { publishedEntry } from './published-entry.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import type { Turn } from './turn.ts';
import { turnEntries } from './turn-entries.ts';
import { writeEntries } from './write-entries.ts';

// What the agent only tells of, and nothing is done about.
type Told = Extract<
  AgentEvent,
  | { kind: 'text-part' | 'text' | 'tool-started' | 'tool-ended' }
  | { kind: 'background' | 'published' | 'answering' | 'account-used' }
>;

interface Its {
  readonly parts: SessionParts;
  readonly log: SessionLog;
  readonly leftRunning: LeftRunning;
  // The one that runs.
  readonly turn: () => Turn | undefined;
  // What pays for it, if that is known.
  readonly account: () => string | undefined;
  // It answers with this model.
  readonly answering: (model: string) => void;
}

// What an agent tells of its turn while it runs, and what it leaves beside it.
export class HeardInTurn {
  readonly #its: Its;

  constructor(its: Its) {
    this.#its = its;
  }

  // What is only written down or shown, and changes nothing about what is done next.
  hear(event: Told): void {
    switch (event.kind) {
      case 'text-part':
        this.#its.turn()?.stream(event.text);
        return;
      case 'text':
        // A subagent talks to the agent and not to the person.
        if (event.within === undefined) this.#say(event.text);
        return;
      case 'tool-started':
        this.atWork();
        this.#its.turn()?.tool(event);
        return;
      case 'tool-ended':
        this.#toolEnded(event);
        return;
      case 'background':
        this.#background(event.work);
        return;
      case 'published':
        this.#published(event);
        return;
      case 'account-used': {
        const account = this.#its.account();
        if (account !== undefined) this.#its.parts.accountUse.heard(account, event);
        return;
      }
      case 'answering':
        this.#its.answering(event.model);
    }
  }

  // In a turn that it opened for the warning of an update, and that was none to speak of until now.
  atWork(): void {
    const turn = this.#its.turn();
    if (turn?.isAside !== true) return;
    this.#write([turnEntries.works(this.#its.log)]);
    turn.isAtWork();
  }

  // Also without a turn, as a subagent in the background goes on after the one it began in.
  #toolEnded(event: Extract<AgentEvent, { kind: 'tool-ended' }>): void {
    const { id, output, failed } = event;
    this.#its.parts.details.ended({ session: this.#its.log.session, id, output, failed });
    this.#its.turn()?.tool(event);
  }

  // What the agent has left running by now.
  #background(work: readonly BackgroundWork[]): void {
    this.#its.leftRunning.changed(() => {
      this.#write([this.#its.leftRunning.entry(work)]);
    });
  }

  #published(event: Extract<AgentEvent, { kind: 'published' }>): void {
    const entry = publishedEntry(this.#its.log, event);
    if (entry) this.#write([entry]);
  }

  #say(text: string): void {
    const turn = this.#its.turn();
    if (!turn || text === '') return;
    this.#write(turnEntries.say(this.#its.log, turn, text));
    turn.finishPiece(text);
  }

  #write(drafts: Parameters<typeof writeEntries>[1]): void {
    writeEntries(this.#its.parts, drafts);
  }
}
