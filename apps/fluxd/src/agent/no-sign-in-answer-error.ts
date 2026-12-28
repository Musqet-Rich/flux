export class NoSignInAnswerError extends Error {
  constructor() {
    super('the agent did not say which account it is signed in to');
    this.name = 'NoSignInAnswerError';
  }
}
