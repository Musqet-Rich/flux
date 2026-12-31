// The proxy in front of the relay in a rehearsal, as docs/relay-image.md wants one: HTTPS, WebSockets,
// the address of the client at the end of X-Forwarded-For, and Strict-Transport-Security. It needs
// nothing but Node, as it runs alone in a container too.
//
// `node proxy.ts <folder> <host> <port>`: the folder has the certificate, and the file `to` with the
// relays, one `host:port` in each line. It is read for each connection, and they take turns. A file
// `swallow` with `up <host>` or `down <host>` has it swallow what an app sends to that relay, or gets from
// it: the connection stands, and neither end is told. `proxy-lines.ts` reads what it writes.
import { existsSync, readFileSync } from 'node:fs';
import type { IncomingMessage, RequestOptions } from 'node:http';
import { request } from 'node:http';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { type Duplex, Transform } from 'node:stream';

const [folder = '', host = '', port = ''] = process.argv.slice(2);
const read = (name: string): string => readFileSync(join(folder, name), 'utf8');

let turn = 0;
const onward = ({
  url,
  method,
  headers,
  socket,
}: IncomingMessage): RequestOptions & { host: string } => {
  const relays = read('to').split('\n').filter(Boolean);
  const [to = '', at = ''] = (relays[turn % relays.length] ?? '').split(':');
  turn += 1;
  const before = headers['x-forwarded-for'];
  const from = [...(before === undefined ? [] : [before]), socket.remoteAddress].join(', ');
  return {
    host: to,
    port: Number(at),
    path: url,
    method,
    headers: { ...headers, 'x-forwarded-for': from },
    agent: false,
  };
};

const server = createServer(
  { key: read('key.pem'), cert: read('certificate.pem') },
  (asked, to) => {
    const passed = request(onward(asked), (answer) => {
      const always = { 'strict-transport-security': 'max-age=31536000' };
      to.writeHead(answer.statusCode ?? 502, { ...answer.headers, ...always });
      answer.pipe(to);
    });
    passed.on('error', () => {
      if (!to.headersSent) to.writeHead(502);
      to.end();
    });
    asked.pipe(passed);
  },
);

let lines = 0;
const swallowing = (way: 'up' | 'down', line: number, whose: string, relay: string): Transform =>
  new Transform({
    transform: (bytes: Buffer, _, done) => {
      const isIt =
        existsSync(join(folder, 'swallow')) && read('swallow').trim() === `${way} ${relay}`;
      if (whose !== 'app' || !isIt) {
        done(null, bytes);
        return;
      }
      console.log(`swallowed ${String(line)} ${String(bytes.length)}`);
      done();
    },
  });

const open = new Map<Duplex, 'app' | 'box'>();
server.on('upgrade', (asked, socket, head) => {
  const whose = asked.headers['user-agent']?.includes('Mozilla') === true ? 'app' : 'box';
  open.set(socket, whose);
  socket.on('close', () => {
    open.delete(socket);
  });
  const to = onward(asked);
  const passed = request(to);
  socket.on('error', () => {
    passed.destroy();
  });
  passed.on('error', () => {
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
  });
  passed.on('response', ({ statusCode, statusMessage }) => {
    socket.end(`HTTP/1.1 ${String(statusCode)} ${statusMessage ?? ''}\r\n\r\n`);
  });
  passed.on('upgrade', ({ rawHeaders }, relay, first) => {
    const answered = rawHeaders.flatMap((name, at) =>
      at % 2 === 0 ? [`${name}: ${rawHeaders[at + 1] ?? ''}`] : [],
    );
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${answered.join('\r\n')}\r\n\r\n`);
    socket.write(first);
    relay.write(head);
    lines += 1;
    const line = lines;
    console.log(`line ${String(line)} ${whose} ${to.host}`);
    relay.pipe(swallowing('down', line, whose, to.host)).pipe(socket);
    socket.pipe(swallowing('up', line, whose, to.host)).pipe(relay);
    relay.on('error', () => {
      socket.destroy();
    });
    relay.on('close', () => {
      socket.destroy();
    });
    socket.on('close', () => {
      console.log(`gone ${String(line)}`);
      relay.destroy();
    });
  });
  passed.end();
});

server.listen(Number(port), host, () => {
  console.log(`proxy listening on ${String((server.address() as AddressInfo).port)}`);
});
// Ends the connections of the apps, or of the boxes, as a network does that fails for a moment.
const ends = { SIGUSR2: 'app', SIGHUP: 'box' } as const;
for (const signal of ['SIGUSR2', 'SIGHUP'] as const) {
  process.on(signal, () => {
    for (const [socket, whose] of open) if (whose === ends[signal]) socket.destroy();
  });
}
process.once('SIGTERM', () => process.exit(0));
