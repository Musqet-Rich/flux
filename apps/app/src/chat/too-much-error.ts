// Reading a message would cost more than it may.
export class TooMuchError extends Error {
  override name = 'TooMuchError';
}
