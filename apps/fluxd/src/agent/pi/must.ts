import { AgentRefusedError } from '../agent-refused-error.ts';
import type { PiAnswer } from './pi-requests.ts';

// What Pi answered, when it may not refuse.
export const must = (answer: PiAnswer): Readonly<Record<string, unknown>> => {
  if (!answer.ok) throw new AgentRefusedError(answer.reason);
  return answer.data;
};
