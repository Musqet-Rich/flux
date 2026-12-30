export class NotErasedError extends Error {
  constructor(cause: unknown) {
    super('a deleted session could not be erased', { cause });
    this.name = 'NotErasedError';
  }
}
