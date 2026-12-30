import type { PretendPi } from './pretend-pi.ts';
import { queue, settled, user } from './pretend-pi.ts';

export interface QueueingPi {
  // Takes the first one of the queue, as Pi does once its tools are done. Without any, its turn ends.
  readonly goOn: () => void;
  // What it has read, in order.
  readonly read: string[];
}

// Gives the stand-in a queue that works as the real one. `before` is called before each request about
// the queue, with its number, so that a test can have Pi go on at that very moment.
export const queueingPi = (pi: PretendPi, before: (request: number) => void): QueueingPi => {
  const waiting: string[] = [];
  const read: string[] = [];
  let runs = false;
  let count = 0;
  const hear = (text: string): void => {
    read.push(text);
    pi.say(user(text));
  };
  const next = (): void => {
    before(count);
    count += 1;
  };
  pi.answers['prompt'] = ({ message }) => {
    next();
    const text = String(message);
    if (runs) {
      waiting.push(text);
      pi.say(queue(...waiting));
      return { disposition: 'queued' };
    }
    runs = true;
    queueMicrotask(() => {
      pi.say({ type: 'agent_start' });
      hear(text);
    });
    return { disposition: 'started' };
  };
  pi.answers['clear_queue'] = () => {
    next();
    const steering = waiting.splice(0);
    pi.say(queue());
    return { steering, followUp: [] };
  };
  return {
    read,
    goOn: () => {
      const [text] = waiting.splice(0, 1);
      if (text !== undefined) {
        pi.say(queue(...waiting));
        hear(text);
      } else if (runs) {
        runs = false;
        pi.say(settled);
      }
    },
  };
};
