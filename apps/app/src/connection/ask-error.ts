import type { ErrorCode, FrameError } from '@flux/protocol';

// Besides the codes of a box, those the app gives itself: the box did not answer in time, its
// answer made no sense, the question is larger than any box reads, the connection was closed for
// good, or it is to another box than the one meant. A later box may send others.
export type AskCode = ErrorCode | 'no_answer' | 'bad_answer' | 'too_big' | 'closed' | 'elsewhere';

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
