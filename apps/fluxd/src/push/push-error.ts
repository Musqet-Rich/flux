// Never with anything of the message, the keys or the address in it.
export class PushError extends Error {
  readonly why: 'bad_keys' | 'too_long';

  constructor(why: 'bad_keys' | 'too_long') {
    super(`a notification could not be made: ${why}`);
    this.name = 'PushError';
    this.why = why;
  }
}
