// What was said is sealed, carried and opened, whatever time that takes. Not a test itself.

// How many calls to WebCrypto are still at work.
let inWork = 0;

const { subtle } = crypto;
const counted = new Proxy(subtle, {
  get: (target, name) => {
    const made: unknown = Reflect.get(target, name);
    if (typeof made !== 'function') return made;
    return async (...given: unknown[]): Promise<unknown> => {
      inWork += 1;
      try {
        return await (Reflect.apply(made, target, given) as Promise<unknown>);
      } finally {
        inWork -= 1;
      }
    };
  },
});
Object.defineProperty(crypto, 'subtle', { value: counted, configurable: true });

const QUIET = 3;

// Until nothing has been at work for three looks: what one call gives may begin the next.
// No timer here can hurry it, or be used for it: they are the test's own.
export const carried = async (left = QUIET): Promise<void> => {
  if (left === 0) return;
  await subtle.digest('SHA-256', new Uint8Array(1));
  await carried(inWork === 0 ? left - 1 : QUIET);
};
