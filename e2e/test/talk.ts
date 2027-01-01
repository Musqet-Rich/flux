import assert from 'node:assert/strict';
import { Duplex } from 'node:stream';

// What is read of the answers.
export interface Answer {
  targetId?: string;
  sessionId?: string;
  result?: { value?: string };
  exceptionDetails?: object;
  // Of a picture of the screen.
  data?: string;
  // What a screen reader is told of the page.
  nodes?: { ignored: boolean; role?: { value: string }; name?: { value: string } }[];
}

// What is read of what a tab says by itself.
export interface Said {
  registrations?: { registrationId: string; scopeURL: string }[];
  backgroundServiceEvent?: { eventName: string; instanceId: string };
  // Of what the page asks for.
  request?: { url: string };
  // Of a request that waits for a word of ours.
  requestId?: string;
  // Of the field that asks for a file.
  backendNodeId?: number;
  // Of a download.
  state?: string;
  // Of what the console of the page says.
  type?: string;
  args?: { value?: unknown; description?: string }[];
  entry?: { level: string; text: string; url?: string };
  exceptionDetails?: { text: string; exception?: { description?: string } };
}

interface Heard {
  method?: string;
  params?: Said;
  id?: number;
  result?: Answer;
  error?: { message: string };
}

export interface Talk {
  // `tab`: which one, or none for the browser itself.
  askIn: (tab: object, method: string, params?: object) => Promise<Answer>;
  hears: (method: string, isIt: (params: Said) => boolean) => Promise<Said>;
  // Is told each time that the tab says this.
  follow: (method: string, tell: (params: Said) => void) => void;
}

// The DevTools protocol over the files 3 and 4 of a browser, until it is gone.
export const talk = ([, , , to, from]: readonly unknown[], gone: Promise<unknown>): Talk => {
  assert.ok(to instanceof Duplex && from instanceof Duplex);
  const asked = new Map<number, PromiseWithResolvers<Answer>>();
  void gone.then(() => {
    for (const { reject } of asked.values()) reject(new TypeError('the browser is gone'));
    return null;
  });
  const listeners = new Set<(heard: Heard) => void>();
  let rest = '';
  from.setEncoding('utf8').on('data', (text: string) => {
    const all = (rest + text).split('\0');
    rest = all.pop() ?? '';
    for (const one of all) {
      const heard = JSON.parse(one) as Heard;
      const { id, result, error } = heard;
      for (const listener of listeners) listener(heard);
      const waits = asked.get(id ?? 0);
      asked.delete(id ?? 0);
      if (error === undefined) waits?.resolve(result ?? {});
      else waits?.reject(new TypeError(error.message));
    }
  });
  let last = 0;
  const askIn = (tab: object, method: string, params: object = {}): Promise<Answer> => {
    last += 1;
    const answer = Promise.withResolvers<Answer>();
    asked.set(last, answer);
    to.write(`${JSON.stringify({ id: last, method, params, ...tab })}\0`);
    return answer.promise;
  };
  const follow: Talk['follow'] = (method, tell) => {
    listeners.add((heard) => {
      if (heard.method === method && heard.params) tell(heard.params);
    });
  };
  const hears: Talk['hears'] = async (method, isIt) => {
    const { promise, resolve } = Promise.withResolvers<Said>();
    const listener = (heard: Heard): void => {
      if (heard.method === method && heard.params && isIt(heard.params)) resolve(heard.params);
    };
    listeners.add(listener);
    const said = await promise;
    listeners.delete(listener);
    return said;
  };
  return { askIn, hears, follow };
};
