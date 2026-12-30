import { randomUUID } from 'node:crypto';

import { AgentGoneError } from '../agent-gone-error.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';
import { record } from '../record.ts';

type Message = Readonly<Record<string, unknown>>;

export interface ControlRequests {
  // `read` runs at the very moment the answer comes, before any message after it is looked at.
  readonly ask: <T>(
    request: { readonly subtype: string },
    read: (answer: Message) => T,
  ) => Promise<T>;
  // Takes a `control_response`.
  readonly answered: (message: Message) => void;
  // The process is gone: whoever still waits hears it, and so does whoever asks later.
  readonly fail: () => void;
}

// Questions to Claude and their answers, which can come in any order.
export const controlRequests = (write: (message: object) => void): ControlRequests => {
  const waiting = new Map<string, { done: (response: Message) => void; fail: () => void }>();
  let gone = false;
  return {
    ask: (request, read) => {
      if (gone) return Promise.reject(new AgentGoneError());
      const { promise, resolve, reject } = Promise.withResolvers<ReturnType<typeof read>>();
      const id = randomUUID();
      waiting.set(id, {
        done: ({ subtype, response }) => {
          if (subtype !== 'success') {
            reject(new AgentRefusedError(request.subtype));
            return;
          }
          try {
            resolve(read(record(response)));
          } catch (error) {
            reject(error);
          }
        },
        fail: () => {
          reject(new AgentGoneError());
        },
      });
      write({ type: 'control_request', request_id: id, request });
      return promise;
    },
    answered: (message) => {
      const response = record(message['response']);
      const id = String(response['request_id']);
      const one = waiting.get(id);
      waiting.delete(id);
      one?.done(response);
    },
    fail: () => {
      gone = true;
      const left = [...waiting.values()];
      waiting.clear();
      for (const one of left) one.fail();
    },
  };
};
