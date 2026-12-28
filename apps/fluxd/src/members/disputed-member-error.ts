// The operator approved a member that somebody says was removed, and is not believed. It would not be
// served before that is settled, so nothing was stored.
export class DisputedMemberError extends Error {
  constructor() {
    super(
      'another member says that this one was removed; settle that first, or let it use a new key',
    );
    this.name = 'DisputedMemberError';
  }
}
