// What a release may weigh, in bytes (ADR 0069). Who loads one stops at these, whatever it is sent.
// They hold for every 3.x box that updates itself, so a later release has to keep to them.
export const releaseLimits: {
  readonly manifest: number;
  readonly signature: number;
  readonly file: number;
  readonly files: number;
} = {
  manifest: 65_536,
  // The text of a signature: 88 characters and the end of the line.
  signature: 89,
  // One file. fluxd is about 1 MB.
  file: 33_554_432,
  // How many files.
  files: 32,
};
