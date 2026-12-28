// Nothing of the step was stored, and the next try takes the same numbers (1-log, 3.1 and 3.5).
export class DiskFullError extends Error {
  constructor(cause: unknown) {
    super('the disk is full, so nothing was stored', { cause });
    this.name = 'DiskFullError';
  }
}
