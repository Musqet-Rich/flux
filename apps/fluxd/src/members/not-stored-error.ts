// A change of the member list is not on the disk. A removal in it counts all the same until fluxd
// stops, and is stored with the next change that can be. Nothing else of it counts.
export class NotStoredError extends Error {
  constructor(isFull: boolean, cause: unknown) {
    super(`the member list could not be stored${isFull ? ': the disk is full' : ''}`, { cause });
    this.name = 'NotStoredError';
  }
}
