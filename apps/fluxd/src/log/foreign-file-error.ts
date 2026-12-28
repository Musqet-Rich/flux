export class ForeignFileError extends Error {
  constructor(file: string) {
    super(`${file} is not a log of Flux 3, so it is left alone`);
    this.name = 'ForeignFileError';
  }
}
