// The agent that is installed here does not do what Flux needs. The message is for the person.
export class AgentUnusableError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'AgentUnusableError';
  }
}
