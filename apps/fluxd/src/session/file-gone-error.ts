export class FileGoneError extends Error {
  constructor() {
    super('A file of this message cannot be read on this box any more.');
    this.name = 'FileGoneError';
  }
}
