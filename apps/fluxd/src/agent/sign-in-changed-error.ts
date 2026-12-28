export class SignInChangedError extends Error {
  // Takes the name of a setting, never its value.
  constructor(name: string) {
    super(`${name} is not as it was agreed`);
    this.name = 'SignInChangedError';
  }
}
