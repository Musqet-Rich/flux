import type { ErrorCode, FrameError } from '@flux/protocol';

// Besides the codes of a box, those the app gives itself: the box did not answer in time, its
// answer made no sense, or the connection was closed for good. A later box may send others.
export type AskCode = ErrorCode | 'no_answer' | 'bad_answer' | 'closed';

export class AskError extends Error {
  readonly code: string;
  // With `newer`: the exact text of the entry in force.
  readonly entry: string | undefined;

  constructor(error: FrameError) {
    super(error.text);
    this.name = 'AskError';
    this.code = error.code;
    this.entry = error.entry;
  }

  static own(code: AskCode, text: string): AskError {
    return new AskError({ code, text });
  }
}
