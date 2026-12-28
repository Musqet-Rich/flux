// What this folder throws. The codes are for logs and tests; nothing secret is in them.
export type SecureErrorCode =
  // A text or bytes that are no key.
  | 'bad_key'
  // A public key that gives every private key the same secret.
  | 'weak_key'
  // The channel is closed, by us or by one of the errors below.
  | 'closed'
  // The other side has not shown yet that it holds its key.
  | 'too_early'
  // Not a sealed frame, or one that holds no text.
  | 'bad_frame'
  // A frame was left out, repeated or moved.
  | 'out_of_order'
  // Made without the key, or changed on the way.
  | 'not_genuine'
  // A message or a frame above its limit.
  | 'too_long'
  // As many frames as one key may seal.
  | 'used_up';

export class SecureError extends Error {
  override readonly name = 'SecureError';
  readonly code: SecureErrorCode;

  constructor(code: SecureErrorCode) {
    super(code);
    this.code = code;
  }
}
