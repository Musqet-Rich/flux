// What is to be added or removed does not describe a member.
export class NotAMemberError extends Error {
  constructor() {
    super('this is no member that can be added or removed');
    this.name = 'NotAMemberError';
  }
}
