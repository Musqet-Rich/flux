// What this folder throws. The codes are for logs and tests; nothing secret is in them.
export type SecureErrorCode =
  // A text or bytes that are no key.
  | 'bad_key'
  // A public key that gives every private key the same secret.
  | 'weak_key';

export class SecureError extends Error {
  override readonly name = 'SecureError';
  readonly code: SecureErrorCode;

  constructor(code: SecureErrorCode) {
    super(code);
    this.code = code;
  }
}
