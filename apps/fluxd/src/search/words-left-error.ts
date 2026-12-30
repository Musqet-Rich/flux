export class WordsLeftError extends Error {
  constructor(cause: unknown) {
    super('some words of a session could not be taken out of the search index', { cause });
    this.name = 'WordsLeftError';
  }
}
