import { once } from 'node:events';
import { request } from 'node:http';
import { connect } from 'node:net';

// What fetch and WebSocket cannot send to a relay.

// Asks for a WebSocket through a proxy that says it is for this address. Gives the status of the
// answer: 101 if the relay let it in.
const joinFor = (room: string, client: string): Promise<number | undefined> =>
  new Promise((resolve, reject) => {
    const asked = request(room, {
      headers: {
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': Buffer.from('the sample nonce').toString('base64'),
        'x-forwarded-for': client,
      },
    });
    asked.on('error', reject);
    asked.on('upgrade', (response, socket) => {
      socket.destroy();
      resolve(response.statusCode);
    });
    asked.on('response', (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    asked.end();
  });

// Sends half a request and stays, which keeps a relay from ending by itself for a second.
const half = async (address: string): Promise<void> => {
  const socket = connect(Number(new URL(address).port), '127.0.0.1');
  socket.on('error', () => {});
  await once(socket, 'connect');
  socket.write('GET / HTTP/1.1\r\n');
};

export const askRelay = { joinFor, half };
