import type { SessionState } from '@flux/protocol';

// A session in which nothing has happened. What does not apply is `null`, never left out.
export const freshState: SessionState = {
  run: 'finished',
  since: null,
  why: null,
  awaySince: null,
  doing: 'none',
  afterTurn: null,
  turn: null,
  background: null,
  context: null,
  contextCompacted: null,
  folder: null,
  repo: null,
  branch: null,
  pullRequests: null,
  foundSignIns: null,
  model: null,
  effort: null,
  answered: null,
};
