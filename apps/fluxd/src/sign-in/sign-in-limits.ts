export interface SignInLimits {
  // In milliseconds: all of it, from when it was asked for.
  readonly whole: number;
  // Until the command has said its address, and from the code until it has ended.
  readonly link: number;
  readonly check: number;
  // Between asking it to end and ending it.
  readonly harder: number;
  // For signing out again.
  readonly undo: number;
  // In bytes, of all that it says.
  readonly output: number;
}

export const signInLimits: SignInLimits = {
  whole: 10 * 60_000,
  link: 30_000,
  check: 60_000,
  harder: 2000,
  undo: 10_000,
  output: 64 * 1024,
};
