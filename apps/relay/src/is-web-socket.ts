import type { IncomingMessage } from 'node:http';

// Any other upgrade, such as to HTTP/2, is an offer that may be left alone: the request is then
// answered as if it had not made one.
export const isWebSocket = (request: IncomingMessage): boolean =>
  request.headers.upgrade?.toLowerCase() === 'websocket';
