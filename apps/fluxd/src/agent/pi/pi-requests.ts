import { AgentGoneError } from '../agent-gone-error.ts';
import { record } from '../record.ts';

type Message = Readonly<Record<string, unknown>>;

export type PiAnswer =
  | { readonly ok: true; readonly data: Message }
  // In Pi's own words.
  | { readonly ok: false; readonly reason: string };

export interface PiRequests {
  // `read` runs at the very moment the answer comes, before any message after it is looked at.
  readonly ask: <T>(type: string, more: object, read: (answer: PiAnswer) => T) => Promise<T>;
  // Takes a `response`.
  readonly answered: (message: Message) => void;
  // The process is gone: whoever still waits hears it, and so does whoever asks later.
  readonly fail: () => void;
}

const answerIn = ({ success, data, error }: Message): PiAnswer =>
  success === true
    ? { ok: true, data: record(data) }
    : {
        ok: false,
        reason: typeof error === 'string' && error !== '' ? error : 'it gave no reason',
      };

// What Pi is asked, and its answers, which can come in any order.
export const piRequests = (write: (message: object) => void): PiRequests => {
  const waiting = new Map<string, { done: (answer: PiAnswer) => void; fail: () => void }>();
  let gone = false;
  let count = 0;
  return {
    ask: (type, more, read) => {
      if (gone) return Promise.reject(new AgentGoneError());
      const { promise, resolve, reject } = Promise.withResolvers<ReturnType<typeof read>>();
      count += 1;
      const id = `flux-${String(count)}`;
      waiting.set(id, {
        done: (answer) => {
          try {
            resolve(read(answer));
          } catch (error) {
            reject(error);
          }
        },
        fail: () => {
          reject(new AgentGoneError());
        },
      });
      write({ id, type, ...more });
      return promise;
    },
    answered: (message) => {
      const id = String(message['id']);
      const one = waiting.get(id);
      waiting.delete(id);
      one?.done(answerIn(message));
    },
    fail: () => {
      gone = true;
      const left = [...waiting.values()];
      waiting.clear();
      for (const one of left) one.fail();
    },
  };
};
