import type { KnownEntry, QueueItem } from '@flux/protocol';

export type CommandEntry = Extract<KnownEntry, { kind: 'command' }>;

// What running sessions reads from the log beyond `LogStore`.
export interface LogReads {
  // Of each command without any result, the first entry, in the order of their stamps. Those for
  // other boxes are in it too.
  openCommands: () => CommandEntry[];
  // Whether a command has a result, `started` included.
  hasResult: (id: string) => boolean;
  // The messages that wait or are held, in the order they will run: steers first, then by the first
  // entry of each.
  queue: (session: string) => QueueItem[];
}
