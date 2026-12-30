export class DetailsLeftError extends Error {
  constructor() {
    super('some details could not be deleted');
    this.name = 'DetailsLeftError';
  }
}
