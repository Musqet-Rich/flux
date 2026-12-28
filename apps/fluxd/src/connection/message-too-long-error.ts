import { longestMessage } from './longest-message.ts';

// Whoever answers a member has to split what is longer. Nothing was sent.
export class MessageTooLongError extends Error {
  constructor() {
    super(`a message to a member has at most ${longestMessage} bytes`);
    this.name = 'MessageTooLongError';
  }
}
