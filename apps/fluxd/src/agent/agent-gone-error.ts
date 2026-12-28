export class AgentGoneError extends Error {
  constructor() {
    super('the agent process is gone');
    this.name = 'AgentGoneError';
  }
}
