export interface ShellLimits {
  // Of what one command says, in UTF-16 units.
  readonly output: number;
  // Of one answer. As JSON a unit can take six bytes, and an answer has 256 KB.
  readonly answer: number;
  // The rest in milliseconds. A command has this long.
  readonly run: number;
  // Between one way to end it and the next, harder one.
  readonly harder: number;
  // What it started may hold its output open. After the hardest way that is waited for no longer.
  readonly open: number;
  // What comes within this time goes in one answer.
  readonly bundle: number;
  // An answer waits so long for something to say, well within the 15 seconds an app waits for it.
  readonly wait: number;
  // Nobody has asked for so long: the app is gone, and not only its line.
  readonly unread: number;
}

export const shellLimits: ShellLimits = {
  output: 256 * 1024,
  answer: 32 * 1024,
  run: 10 * 60_000,
  harder: 2000,
  open: 500,
  bundle: 30,
  wait: 10_000,
  unread: 60_000,
};
