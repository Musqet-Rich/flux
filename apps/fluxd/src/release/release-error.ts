// A release cannot be made or signed as asked. The message is for whoever makes it.
export class ReleaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReleaseError';
  }
}
