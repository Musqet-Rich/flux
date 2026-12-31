export interface ToLoad {
  readonly url: string;
  // In bytes. It is read no further than that.
  readonly max: number;
  // In milliseconds, from the question to the last byte.
  readonly within: number;
  // Ends it sooner.
  readonly signal: AbortSignal;
}

// - `missing`: there is no such thing.
// - `too_large`: it was more than `max`.
// - `unreachable`: anything else. Trying later may help.
export type Loaded =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly why: 'missing' | 'too_large' | 'unreachable' };

const mostSteps = 5;
const isRedirect = new Set([301, 302, 303, 307, 308]);

const ask = async (url: URL, signal: AbortSignal, steps = 0): Promise<Response> => {
  const answer = await fetch(url, {
    signal,
    redirect: 'manual',
    // GitHub wants a name. It learns nothing about this box from it.
    headers: { 'user-agent': 'fluxd' },
  });
  const place = answer.headers.get('location');
  if (!isRedirect.has(answer.status) || place === null) return answer;
  await answer.body?.cancel();
  const next = new URL(place, url);
  // Never on to an address without encryption. The first one is from our own code.
  if (steps === mostSteps || (next.protocol !== 'https:' && next.origin !== url.origin)) {
    throw new TypeError('it leads elsewhere');
  }
  return ask(next, signal, steps + 1);
};

// Each piece is copied and let go, as a small one takes far more memory than its bytes.
const read = async (answer: Response, max: number): Promise<Uint8Array | undefined> => {
  const body: AsyncIterable<Uint8Array> | null = answer.body;
  let all = Buffer.alloc(Math.min(max, 65_536));
  let size = 0;
  for await (const piece of body ?? []) {
    const next = size + piece.length;
    // Leaving here ends the connection too.
    if (next > max) return undefined;
    if (next > all.length) {
      const larger = Buffer.alloc(Math.min(max, Math.max(next, all.length * 2)));
      larger.set(all.subarray(0, size));
      all = larger;
    }
    all.set(piece, size);
    size = next;
  }
  return all.subarray(0, size);
};

// Loads something from the internet whole, or nothing of it. Never throws, and gives no word of what was
// answered.
export const loadBytes = async ({ url, max, within, signal }: ToLoad): Promise<Loaded> => {
  try {
    const until = AbortSignal.any([signal, AbortSignal.timeout(within)]);
    const answer = await ask(new URL(url), until);
    if (answer.status !== 200) {
      await answer.body?.cancel();
      return { ok: false, why: answer.status === 404 ? 'missing' : 'unreachable' };
    }
    const bytes = await read(answer, max);
    return bytes === undefined ? { ok: false, why: 'too_large' } : { ok: true, bytes };
  } catch {
    return { ok: false, why: 'unreachable' };
  }
};
