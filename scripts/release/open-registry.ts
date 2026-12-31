import { createHash } from 'node:crypto';

import { BuildError } from '../build-error.ts';
import { jsonAt } from './json-at.ts';
import { NoAnswer } from './no-answer.ts';

export interface StoredManifest {
  // That of the bytes that came.
  readonly digest: string;
  // What the registry says it is. Docker goes by this.
  readonly type: string;
  readonly bytes: Uint8Array;
}

export interface Registry {
  // By tag or by digest.
  readonly manifest: (reference: string) => Promise<StoredManifest>;
  readonly blob: (digest: string) => Promise<Uint8Array>;
}

const manifestTypes = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

const digestOf = (bytes: Uint8Array): string =>
  `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

interface Answer {
  readonly response: Response;
  readonly bytes: Uint8Array;
}

const load = async (
  url: URL,
  patience: number,
  headers: Record<string, string> = {},
): Promise<Answer> => {
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(patience) });
    return { response, bytes: new Uint8Array(await response.arrayBuffer()) };
  } catch {
    throw new NoAnswer(`${url.host} does not answer, or not to the end.`);
  }
};

const tokenIn = (bytes: Uint8Array): string | undefined => {
  try {
    const given = jsonAt(JSON.parse(new TextDecoder().decode(bytes)), 'token');
    return typeof given === 'string' ? given : undefined;
  } catch {
    return undefined;
  }
};

// A registry says itself where it gives out the token that even a public image needs.
const askToken = async (
  name: string,
  challenge: string,
  patience: number,
): Promise<string | undefined> => {
  const said = new Map(
    Array.from(challenge.matchAll(/(\w+)="([^"]*)"/gu), ([, key = '', value = '']) => [key, value]),
  );
  const realm = URL.parse(said.get('realm') ?? '');
  if (realm === null) return undefined;
  realm.searchParams.set('service', said.get('service') ?? '');
  realm.searchParams.set('scope', `repository:${name}:pull`);
  return tokenIn((await load(realm, patience)).bytes);
};

const refusal = (host: string, what: string, status: number, ifClosed: string): BuildError => {
  // A clear answer, unlike the others.
  if (status === 404) return new BuildError(`${host} does not have ${what}: it answers 404.`);
  const more = [401, 403].includes(status) ? `\n${ifClosed}` : '';
  return new NoAnswer(`${host} does not give ${what}: it answers ${status}.${more}`);
};

// Reads one image of a registry as anybody can, without signing in. Whatever is asked for by its
// digest is held against it. `ifClosed` says what to do if only who is signed in may read it.
// `patience` is for each answer to its end, in milliseconds: a layer has tens of megabytes, and the
// line may be slow.
export const openRegistry = (
  address: string,
  name: string,
  ifClosed = 'Only who is signed in may read it, or it is not there.',
  patience = 300_000,
): Registry => {
  let token: string | undefined;

  const read = async (kind: string, reference: string): Promise<Answer> => {
    const url = new URL(`/v2/${name}/${kind}/${reference}`, address);
    const ask = () =>
      load(url, patience, {
        accept: manifestTypes,
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      });
    let answer = await ask();
    if (answer.response.status === 401) {
      const challenge = answer.response.headers.get('www-authenticate') ?? '';
      token = await askToken(name, challenge, patience);
      if (token !== undefined) answer = await ask();
    }
    const { ok, status } = answer.response;
    if (!ok) throw refusal(url.host, `${name} (${reference})`, status, ifClosed);
    if (reference.startsWith('sha256:') && digestOf(answer.bytes) !== reference) {
      throw new BuildError(`${url.host} gave something else than ${reference}.`);
    }
    return answer;
  };

  return {
    manifest: async (reference) => {
      const { response, bytes } = await read('manifests', reference);
      const type = response.headers.get('content-type') ?? '';
      return { digest: digestOf(bytes), type, bytes };
    },
    blob: async (digest) => (await read('blobs', digest)).bytes,
  };
};
