import type { ErrorCode, FrameError } from '@flux/protocol';

// Why an app gets no answer. `text` is for people.
export const refusal = (code: ErrorCode, text: string): { error: FrameError } => ({
  error: { code, text },
});
