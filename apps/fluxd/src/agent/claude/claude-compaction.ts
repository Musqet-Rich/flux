import type { CompactResult } from '../agent.ts';
import { undocumented } from './undocumented.ts';

export type { CompactMargin } from './compact-margin.ts';

type Message = Readonly<Record<string, unknown>>;

// A compaction Flux asked for. Claude takes it as a message, with an id like any other.
export interface ClaudeCompaction {
  readonly id: string;
  readonly result: Promise<CompactResult>;
  // Takes the `system` messages that come while it runs.
  readonly hear: (message: Message) => void;
  // Its turn is over, or it never began.
  readonly finish: (reason: unknown) => void;
  readonly fail: (error: Error) => void;
}

const text = (value: unknown): value is string => typeof value === 'string' && value !== '';

export const claudeCompaction = (id: string): ClaudeCompaction => {
  const { promise, resolve, reject } = Promise.withResolvers<CompactResult>();
  let sizes: { readonly before: number; readonly after: number } | undefined;
  let error: unknown;
  return {
    id,
    result: promise,
    hear: (message) => {
      sizes ??= undocumented.compacted(message);
      error ??= message['compact_error'];
    },
    // The `result` says success of one that failed too, so only the sizes prove it.
    finish: (reason) => {
      const why = [error, reason].find((one) => text(one)) ?? 'it gave no reason';
      resolve(sizes ? { ok: true, ...sizes } : { ok: false, reason: why });
    },
    fail: reject,
  };
};
