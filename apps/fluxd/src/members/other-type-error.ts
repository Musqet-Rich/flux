// The operator approved a member that this box knows with another type. Nothing was stored.
export class OtherTypeError extends Error {
  constructor() {
    super(
      'this member is known with another type; to change it, remove the member and add it again',
    );
    this.name = 'OtherTypeError';
  }
}
