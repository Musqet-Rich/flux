// An entry that is stored cannot be read any more. `logStore` then works everything out again
// without it and repeats the step, so nobody outside meets this.
export class DamagedEntryError extends Error {
  constructor(log: string, seq: number) {
    super(`entry ${seq} of ${log} is damaged`);
    this.name = 'DamagedEntryError';
  }
}
