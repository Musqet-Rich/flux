// Something that a session had started may still run, so its agent must not be started now.
export class LeftoversError extends Error {
  constructor(why: string) {
    super(`What this session had started before could not be ended: ${why}`);
    this.name = 'LeftoversError';
  }
}
