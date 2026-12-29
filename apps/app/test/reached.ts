import type { Watched } from '../src/connection/watched.ts';

// Until something that changes is as a test wants it. Not a test itself.
export const reached = async <T>(
  { now, watch }: Watched<T>,
  fits: (value: T) => boolean,
): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<true>();
  const look = (): void => {
    if (fits(now())) resolve(true);
  };
  const stop = watch(look);
  look();
  await promise;
  stop();
};
