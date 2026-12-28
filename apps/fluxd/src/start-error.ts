// fluxd cannot start, and the message tells the operator why and what to do. It is shown as it is,
// without a stack. It never holds anything of a file's content.
export class StartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StartError';
  }
}
