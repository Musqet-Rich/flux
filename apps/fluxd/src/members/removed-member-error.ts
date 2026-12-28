// The operator approved a member that was removed. Nothing was stored, as a removal is final.
export class RemovedMemberError extends Error {
  constructor() {
    super('this member was removed, and that is final; to come back it needs a new key');
    this.name = 'RemovedMemberError';
  }
}
