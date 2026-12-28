// What a shared check says when a box does not do what the design promises.
export class CheckFailed extends Error {
  constructor(text: string) {
    super(text);
    this.name = 'CheckFailed';
  }
}
