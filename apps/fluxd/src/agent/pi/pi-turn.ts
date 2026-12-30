import type { AgentEvent, TurnEnd } from '../agent.ts';
import { record } from '../record.ts';

export interface PiTurn {
  readonly answered: string[];
  // Resolves when it is over, also when the process went with it.
  readonly over: PromiseWithResolvers<void>;
  // Why its last answer failed, or Pi refused the message. Pi tries again by itself.
  failure?: string | undefined;
  // The model that gave its last answer.
  answering?: string;
  // Takes note of the files that Pi's own tools change.
  readonly note: (event: AgentEvent) => void;
  readonly files: () => number;
}

const writers = new Set(['write', 'edit']);

// Pi has only its own words for what went wrong: those of its connection, or the status and the text
// that the service sent. It has tried again by then. All else is for the person, as the sign-ins
// that Pi uses are not Flux's to look after.
const isAway = /^(?:Connection error|Request timed out|fetch failed|5\d\d\b)|overloaded/iu;

const endOf = ({ failure }: PiTurn, aborted: boolean): TurnEnd => {
  if (aborted) return { how: 'stopped' };
  if (failure === undefined) return { how: 'finished' };
  return isAway.test(failure)
    ? { how: 'out', why: 'service', reason: failure }
    : { how: 'failed', why: 'other', reason: failure };
};

const begin = (): PiTurn => {
  const writing = new Map<string, string>();
  const written = new Set<string>();
  return {
    answered: [],
    over: Promise.withResolvers(),
    note: (event) => {
      if (event.kind === 'tool-started' && writers.has(event.tool)) {
        const { path } = record(event.input);
        if (typeof path === 'string') writing.set(event.id, path);
      }
      if (event.kind === 'tool-ended' && !event.failed) {
        const path = writing.get(event.id);
        if (path !== undefined) written.add(path);
      }
    },
    files: () => written.size,
  };
};

// One turn: from a message that Pi takes, or the work it begins by itself, until it has settled.
export const piTurn = { begin, endOf };
