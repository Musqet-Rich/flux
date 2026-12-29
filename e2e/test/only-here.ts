import net from 'node:net';

// Loaded before the programs that a test starts, by NODE_OPTIONS: none of them can connect to
// anything but this machine, whatever address it is given or falls back to. So a guard that is
// broken, also on purpose, never reaches the public relay.
interface To {
  host?: string;
  path?: string;
}
const here = new Set(['127.0.0.1', '::1', 'localhost']);

const connect = Reflect.get(net.Socket.prototype, 'connect') as (...given: unknown[]) => net.Socket;
Reflect.set(
  net.Socket.prototype,
  'connect',
  /* rules-allow: needs this */ function only(this: net.Socket, ...given: unknown[]): net.Socket {
    // Node itself hands on what it was given as one list.
    const [first] = Array.isArray(given[0]) ? (given[0] as unknown[]) : given;
    const to: To = typeof first === 'object' && first !== null ? first : {};
    const host = typeof given[1] === 'string' ? given[1] : (to.host ?? 'localhost');
    if (to.path !== undefined || here.has(host)) return Reflect.apply(connect, this, given);
    console.error(`a test tried to reach ${host}`);
    return this.destroy(new Error('nothing outside this machine in a test'));
  },
);
