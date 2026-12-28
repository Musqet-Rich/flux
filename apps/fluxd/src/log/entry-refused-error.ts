import type { Refusal } from '@flux/protocol';

// This box was about to write an entry that no box could read, or that would have no effect.
// `too_long` is for the caller to act on: it cuts the text, or refuses it (1-log, 2.2).
export class EntryRefusedError extends Error {
  readonly refusal: Refusal | 'senseless';

  constructor(kind: string, refusal: Refusal | 'senseless') {
    super(`an entry of kind ${kind} was not written: ${refusal}`);
    this.name = 'EntryRefusedError';
    this.refusal = refusal;
  }
}
