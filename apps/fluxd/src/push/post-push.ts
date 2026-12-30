import type { LookupAllOptions, LookupAddress } from 'node:dns';
import { lookup as lookupName } from 'node:dns';
import type { ClientRequest, IncomingMessage } from 'node:http';
import type { RequestOptions } from 'node:https';
import { request as httpsRequest } from 'node:https';

import { publicAddress } from './public-address.ts';

export interface PushPost {
  endpoint: string;
  authorization: string;
  body: Uint8Array;
}

// - `gone`: nobody gets anything there any more.
// - `later`: it may work then; `after` is how many milliseconds the service asks for.
// - `refused`: it will not work later either.
// - `unreached`: nothing got out, as with no internet. The service cannot have it.
export type PushOutcome =
  | { came: 'sent' | 'gone' | 'refused' | 'unreached' }
  | { came: 'later'; after?: number };

type Found = (error: Error | null, addresses: LookupAddress[]) => void;

export interface PostParts {
  // Both are Node's own, but for a test, which has no push service on the open internet.
  request?: (
    url: string,
    options: RequestOptions,
    answered: (answer: IncomingMessage) => void,
  ) => ClientRequest;
  lookup?: (name: string, options: LookupAllOptions, found: Found) => void;
}

// How long the service keeps it for a phone that is off. The same for each, as is the haste, so
// that neither says what it is about.
const keptFor = 12 * 60 * 60;
const patience = 10_000;
// The name leads to no address on the open internet.
const nowhere = 'EACCES';

const outcomeOf = ({ statusCode = 0, headers }: IncomingMessage): PushOutcome => {
  if (statusCode >= 200 && statusCode < 300) return { came: 'sent' };
  if (statusCode === 404 || statusCode === 410) return { came: 'gone' };
  if (statusCode !== 429 && statusCode < 500) return { came: 'refused' };
  // It may be a date too, which none of them sends.
  const after = Number(headers['retry-after']) * 1000;
  return after > 0 ? { came: 'later', after } : { came: 'later' };
};

// The connection goes to one of the very addresses that were looked at, so a name cannot lead
// elsewhere a moment later.
const safeLookup =
  (lookup: NonNullable<PostParts['lookup']>): NonNullable<RequestOptions['lookup']> =>
  (name, options, found) => {
    lookup(name, { ...options, all: true }, (error, addresses) => {
      const good = error ? [] : publicAddress.among(addresses);
      const [first] = good;
      if (first === undefined) {
        found(error ?? Object.assign(new TypeError('no public address'), { code: nowhere }), []);
      } else if (options.all === true) found(null, good);
      else found(null, first.address, first.family);
    });
  };

// Sends one message. It never rejects. No redirect is followed, and nothing of the answer is kept
// but its number. `ended` gives it up.
export const postPush = (
  { endpoint, authorization, body }: PushPost,
  ended: AbortSignal,
  { request = httpsRequest, lookup = lookupName }: PostParts = {},
): Promise<PushOutcome> => {
  const { promise, resolve } = Promise.withResolvers<PushOutcome>();
  if (!publicAddress.isPossible(endpoint)) return Promise.resolve({ came: 'refused' });
  const asked = request(
    endpoint,
    {
      method: 'POST',
      // A connection of its own, that ends with it.
      agent: false,
      lookup: safeLookup(lookup),
      signal: AbortSignal.any([ended, AbortSignal.timeout(patience)]),
      headers: {
        Authorization: authorization,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        'Content-Length': body.length,
        TTL: keptFor,
        Urgency: 'high',
      },
    },
    (answer) => {
      resolve(outcomeOf(answer));
      answer.destroy();
    },
  );
  // All of it has left, which it does only once the connection is there and is safe.
  let hasLeft = false;
  asked.on('finish', () => {
    hasLeft = true;
  });
  // Also for what goes wrong after the answer.
  asked.on('error', (error: NodeJS.ErrnoException) => {
    resolve({ came: hasLeft || error.code === nowhere ? 'later' : 'unreached' });
  });
  // Some ends come with neither an answer nor an error, such as a 101. Without this it would be waited
  // for without end, and fluxd could not stop.
  asked.on('close', () => {
    resolve({ came: 'later' });
  });
  asked.end(body);
  return promise;
};
