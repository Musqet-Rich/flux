import type { InTime } from './in-time.ts';
import { utf8 } from './utf8.ts';
import type { V2Line } from './v2-line.ts';
import type { Channel } from './v2-protocol.ts';

interface Heard {
  readonly kind: string;
  readonly id?: string;
  readonly ok?: boolean;
  readonly result?: unknown;
  readonly error?: { code: string; message: string };
  readonly event?: { type: string; session: string };
}

export interface V2Device {
  // Asks the daemon, and gives its answer. Rejects if it refuses.
  readonly ask: (method: string, params: object) => Promise<unknown>;
  // Until this many events of this kind came from a session since the device connected.
  readonly hears: (session: string, type: string, count?: number) => Promise<void>;
  readonly close: () => void;
}

// What the sessions did since the device connected.
const eventsOf = (): {
  add: (one: string) => void;
  end: (why: unknown) => void;
  hears: V2Device['hears'];
} => {
  const events: string[] = [];
  let over: { readonly why: unknown } | undefined;
  let more = Promise.withResolvers<void>();
  const change = (): void => {
    more.resolve();
    more = Promise.withResolvers();
  };
  const hears: V2Device['hears'] = async (session, type, count = 1) => {
    if (events.filter((one) => one === `${session} ${type}`).length >= count) return;
    if (over) {
      const why = `the line to V2 ended before ${type} came: ${String(over.why)}`;
      throw new TypeError(why, { cause: over.why });
    }
    await more.promise;
    await hears(session, type, count);
  };
  return {
    hears,
    add: (one) => {
      events.push(one);
      change();
    },
    end: (why) => {
      over = { why };
      change();
    },
  };
};

// Questions and answers over the sealed line.
export const v2Talk = (
  socket: WebSocket,
  line: V2Line,
  channel: Channel,
  inTime: InTime,
): V2Device => {
  const asked = new Map<string, PromiseWithResolvers<unknown>>();
  const events = eventsOf();
  const take = ({ kind, id = '', ok, result, error, event }: Heard): void => {
    if (kind === 'event' && event) {
      events.add(`${event.session} ${event.type}`);
    }
    if (kind !== 'rpc.result') return;
    if (ok === true) asked.get(id)?.resolve(result);
    else asked.get(id)?.reject(new TypeError(`${error?.code ?? ''}: ${error?.message ?? ''}`));
  };
  const listen = async (): Promise<void> => {
    const plain = await channel.open(await line.bytes());
    if (plain !== null) take(JSON.parse(utf8.text(plain)) as Heard);
    await listen();
  };
  // Why nothing comes any more.
  let died: { readonly why: unknown } | undefined;
  listen().catch((error: unknown) => {
    died = { why: error };
    for (const { reject } of asked.values()) reject(error);
    events.end(error);
  });
  return {
    ask: async (method, params) => {
      const [id, answer] = [crypto.randomUUID(), Promise.withResolvers<unknown>()];
      const sealed = await channel.seal(utf8.json({ kind: 'rpc', id, method, params }));
      if (died) throw died.why;
      asked.set(id, answer);
      socket.send(sealed);
      return inTime(`V2 answers ${method}`, answer.promise);
    },
    hears: (session, type, count) =>
      inTime(`V2 tells of ${type} in ${session}`, events.hears(session, type, count)),
    close: () => {
      socket.close();
    },
  };
};
