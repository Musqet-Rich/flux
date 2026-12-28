// The disk has damaged the file of the log itself, not only an entry in it. At the next start what
// can still be read of it goes into a new file.
export class DamagedFileError extends Error {
  constructor(reason: unknown) {
    super('the file of the log is damaged', { cause: reason });
    this.name = 'DamagedFileError';
  }
}
