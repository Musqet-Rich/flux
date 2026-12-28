// A change of the member list is not on the disk. A removal in it counts all the same until fluxd
// stops, and is stored with the next change that can be. Nothing else of it counts.
export class NotStoredError extends Error {
  readonly isFull: boolean;
  // The new records that count all the same. Every connected member has to hear of them now.
  readonly removals: readonly string[];

  constructor(isFull: boolean, cause: unknown, removals: readonly string[] = []) {
    super(`the member list could not be stored${isFull ? ': the disk is full' : ''}`, { cause });
    this.name = 'NotStoredError';
    this.isFull = isFull;
    this.removals = removals;
  }
}
