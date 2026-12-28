export class V2PortError extends Error {
  constructor(port: number) {
    super(`FLUX3_RELAY_PORT is ${port}, which is V2's relay port; choose another one`);
    this.name = 'V2PortError';
  }
}
