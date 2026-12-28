import type { AnsweringHello, OpeningHello, OtherVersion } from '../handshake-hello.ts';
import { handshakeHello } from '../handshake-hello.ts';
import { handshakeVersion } from '../handshake-version.ts';
import type { Reading } from '../read-json.ts';
import { base64url } from './base64url.ts';
import { utf8 } from './utf8.ts';

// The two hellos as the bytes that travel: their JSON and nothing around it.

const nonceLength = 16;

const makeNonce = (): string =>
  base64url.encode(crypto.getRandomValues(new Uint8Array(nonceLength)));

const write = (hello: OpeningHello | AnsweringHello): Uint8Array<ArrayBuffer> =>
  utf8.encode(JSON.stringify(hello));

const opening = (fields: Omit<OpeningHello, 'v'>): Uint8Array<ArrayBuffer> =>
  write({ v: handshakeVersion, ...fields });

const answering = (fields: Omit<AnsweringHello, 'v'>): Uint8Array<ArrayBuffer> =>
  write({ v: handshakeVersion, ...fields });

const taken = <T>(reading: Reading<T>): T | undefined => (reading.ok ? reading.value : undefined);

// Nothing if the bytes are no hello.
const readOpening = (data: Uint8Array<ArrayBuffer>): OpeningHello | OtherVersion | undefined =>
  taken(handshakeHello.opening(utf8.decode(data)));

const readAnswering = (data: Uint8Array<ArrayBuffer>): AnsweringHello | OtherVersion | undefined =>
  taken(handshakeHello.answering(utf8.decode(data)));

export const helloBytes: {
  makeNonce: typeof makeNonce;
  opening: typeof opening;
  answering: typeof answering;
  readOpening: typeof readOpening;
  readAnswering: typeof readAnswering;
} = { makeNonce, opening, answering, readOpening, readAnswering };
