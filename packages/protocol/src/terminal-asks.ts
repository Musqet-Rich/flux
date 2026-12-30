import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// How a command is over, if it was not by itself. `stopped`: the operator did it, or nobody asked for
// its output any more. `late`: it took too long. `full`: it said more than the box takes.
export type CutShort = 'stopped' | 'late' | 'full';

export interface TerminalEnd {
  // `null` if a signal ended it, which `signal` then names, or if it could not be started.
  code: number | null;
  signal: string | null;
  why?: CutShort | undefined;
}

// A simple terminal: one command at a time, that nobody can type into and that leaves nothing for the
// next one, not even its folder. A place is a session, or the box itself if none is named. An app
// names no folder: the box knows it. Everything here is only for the app that asked, and in no log.
export interface TerminalRequests {
  // The folder a command would run in, as people write it. `no_folder`: it is not there now.
  'terminal.where': { params: { session?: string | undefined }; result: { folder: string } };
  // The app makes the `id`. One that was run already is not run again, so a request that comes twice
  // does no harm. `busy`: another one of this app still runs at this place.
  'terminal.run': {
    params: { id: string; session?: string | undefined; command: string };
    result: Record<string, unknown>;
  };
  // What it has said from `from` on, in UTF-16 units, and how it ended once there is no more after
  // this. The answer waits until there is something, or for a few seconds, and is empty then: the app
  // asks again from where it is, also after a break. A command that nobody reads is ended after a
  // minute. `not_found`: the box does not know it, or no longer.
  'terminal.read': {
    params: { id: string; from: number };
    result: { text: string; end?: TerminalEnd | undefined };
  };
  // Ends it and what it has started, gently at first, except what has left its process group. Also
  // fine if it is over.
  'terminal.stop': { params: { id: string }; result: Record<string, unknown> };
}

type Half<H extends 'params' | 'result'> = {
  [M in keyof TerminalRequests]: Guard<TerminalRequests[M][H]>;
};

const { isShape, isEither, isOneOf, isOptional, isRecord, isString, isText, isWhole } = guards;

const isNull = (value: unknown): value is null => value === null;

const longestCommand = 16_384;

const isEnd = isShape<TerminalEnd>({
  code: isEither(isNull, isWhole(0)),
  signal: isEither(isNull, isText(64)),
  why: isOptional(isOneOf(['stopped', 'late', 'full'])),
});

const params: Half<'params'> = {
  'terminal.where': isShape<TerminalRequests['terminal.where']['params']>({
    session: isOptional(ids.isSession),
  }),
  'terminal.run': isShape<TerminalRequests['terminal.run']['params']>({
    id: ids.isRandom,
    session: isOptional(ids.isSession),
    command: isText(longestCommand),
  }),
  'terminal.read': isShape<TerminalRequests['terminal.read']['params']>({
    id: ids.isRandom,
    from: fields.isCount,
  }),
  'terminal.stop': isShape<TerminalRequests['terminal.stop']['params']>({ id: ids.isRandom }),
};

const results: Half<'result'> = {
  'terminal.where': isShape<TerminalRequests['terminal.where']['result']>({
    folder: fields.isFolder,
  }),
  'terminal.run': isRecord,
  'terminal.read': isShape<TerminalRequests['terminal.read']['result']>({
    text: isString,
    end: isOptional(isEnd),
  }),
  'terminal.stop': isRecord,
};

export const terminalAsks: {
  // The name of the feature of a box that has a terminal (2-messages-versions, 2.6).
  name: string;
  // Of a command, in UTF-16 units.
  longestCommand: number;
  params: typeof params;
  results: typeof results;
} = { name: 'terminal', longestCommand, params, results };
