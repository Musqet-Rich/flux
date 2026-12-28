export class SessionRunningError extends Error {
  constructor(session: string) {
    super(`an earlier process of session ${session} is still running`);
    this.name = 'SessionRunningError';
  }
}
