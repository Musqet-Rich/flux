export class AgentRefusedError extends Error {
  constructor(what: string) {
    super(`the agent refused: ${what}`);
    this.name = 'AgentRefusedError';
  }
}
