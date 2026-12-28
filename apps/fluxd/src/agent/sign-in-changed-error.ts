export class SignInChangedError extends Error {
  // Takes the name of a setting, never its value.
  constructor(name: string) {
    super(`${name} was agreed to, and is no longer where it was found`);
    this.name = 'SignInChangedError';
  }
}
