export class HistoryUnreadableError extends Error {
  constructor(session: string) {
    super(`the history of session ${session} cannot be read`);
    this.name = 'HistoryUnreadableError';
  }
}
