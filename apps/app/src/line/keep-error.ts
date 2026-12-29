// Why this browser cannot be a member, so the operator is told.
export type KeepErrorCode = 'no_key' | 'loses_key' | 'no_storage' | 'damaged';

const sentences: Record<KeepErrorCode, string> = {
  no_key:
    'This browser cannot make the kind of key that Flux needs. Update it, or use another one.',
  loses_key:
    'This browser cannot keep the kind of key that Flux needs. Update it, or use another one.',
  no_storage:
    'This browser does not let Flux keep its key. A private window or a full disk can be the reason. If it is neither, use another browser.',
  damaged: 'What Flux kept in this browser cannot be read any more. Pair this device again.',
};

// Holds a sentence for people, and never what the browser said or what was to be kept.
export class KeepError extends Error {
  override readonly name = 'KeepError';
  readonly code: KeepErrorCode;

  constructor(code: KeepErrorCode) {
    super(sentences[code]);
    this.code = code;
  }
}
