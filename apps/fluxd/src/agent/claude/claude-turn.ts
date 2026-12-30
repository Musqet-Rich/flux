import type { AgentEvent } from '../agent.ts';
import { record } from '../record.ts';

export interface ClaudeTurn {
  // For a compaction Flux asked for.
  readonly compacting: boolean;
  // Nobody is told of such a turn, unless a message was read in it or the wrong account pays.
  readonly hidden: boolean;
  readonly answered: readonly string[];
  // Resolves when it is over, also when the process went with it.
  readonly over: PromiseWithResolvers<void>;
  stopping: boolean;
  // It uses another sign-in than was agreed to.
  otherSignIn: boolean;
  limit?: unknown;
  // A message was read. Told at once, or as soon as the turn is announced.
  readonly read: (id: string) => void;
  // Says that the turn is open, the first time it is called.
  readonly announce: () => void;
  // Takes note of what the turn's content tells of files and speed.
  readonly note: (
    message: Readonly<Record<string, unknown>>,
    events: readonly AgentEvent[],
  ) => void;
  readonly facts: () => { readonly files: number; readonly fast?: boolean };
}

const writers = new Set(['Write', 'Edit', 'NotebookEdit']);

const fileOf = (event: AgentEvent & { kind: 'tool-started' }): string | undefined => {
  const { file_path: file, notebook_path: notebook } = record(event.input);
  const path = file ?? notebook;
  return writers.has(event.tool) && typeof path === 'string' ? path : undefined;
};

// One turn, from the first message Claude read for it, or from its `init`, to its `result`.
export const claudeTurn = (emit: (event: AgentEvent) => void, compacting = false): ClaudeTurn => {
  const answered: string[] = [];
  const writing = new Map<string, string>();
  const written = new Set<string>();
  let announced = false;
  let fast: boolean | undefined;
  const tellRead = (id: string): void => {
    emit({ kind: 'message', id, state: 'read' });
  };
  const announce = (): void => {
    if (announced || turn.hidden) return;
    announced = true;
    emit({ kind: 'turn-opened', by: answered.length > 0 ? 'message' : 'agent' });
    for (const id of answered) tellRead(id);
  };
  const turn: ClaudeTurn = {
    compacting,
    get hidden() {
      return compacting && answered.length === 0 && !turn.otherSignIn;
    },
    answered,
    over: Promise.withResolvers(),
    stopping: false,
    otherSignIn: false,
    read: (id) => {
      answered.push(id);
      if (announced) tellRead(id);
      else if (compacting) announce();
    },
    announce,
    note: (message, events) => {
      const { speed } = record(record(message['message'])['usage']);
      if (typeof speed === 'string') fast = fast === true || speed === 'fast';
      for (const event of events) {
        if (event.kind === 'tool-started') {
          const file = fileOf(event);
          if (file !== undefined) writing.set(event.id, file);
        }
        if (event.kind === 'tool-ended' && !event.failed) {
          const file = writing.get(event.id);
          if (file !== undefined) written.add(file);
        }
      }
    },
    facts: () => ({ files: written.size, ...(fast !== undefined && { fast }) }),
  };
  return turn;
};
