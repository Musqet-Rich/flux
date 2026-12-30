// Where the parts of one file are kept until the device has it.
export interface HeldFile {
  // Behind those that are there.
  add: (part: Uint8Array<ArrayBuffer>) => Promise<void>;
  // All of it, once the last part is there.
  whole: () => Promise<Blob>;
  // Nobody needs it any more. Never fails, and may be called more than once.
  drop: () => Promise<void>;
}
