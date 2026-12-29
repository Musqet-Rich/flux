// Why this browser cannot be a member. There is no weaker way to go on, so the operator is told.
export type KeepErrorCode = 'no_key' | 'loses_key' | 'no_storage' | 'damaged';

const sentences: Record<KeepErrorCode, string> = {
  no_key:
    'This browser cannot make the kind of key that Flux needs. Update it, or use another one.',
  // WebKit up to Safari 27.2 takes an X25519 key into IndexedDB and gives back `null`
  // (bugs.webkit.org, 312279 and 328001). Every browser on an iPhone is WebKit.
  loses_key:
    'This browser cannot keep the kind of key that Flux needs. Safari cannot do it yet, nor can any browser on an iPhone or iPad. Use another browser, or wait for an update from Apple.',
  no_storage:
    'This browser does not let Flux keep its key. A private window can be the reason. Use a normal one, or another browser.',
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
