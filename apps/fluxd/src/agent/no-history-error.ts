export class NoHistoryError extends Error {
  constructor(session: string) {
    super(`the agent has no history of session ${session}`);
    this.name = 'NoHistoryError';
  }
}
