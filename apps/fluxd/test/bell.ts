export interface Bell {
  readonly ring: () => void;
  // Resolves once this holds. Looks again at every ring.
  readonly until: (holds: () => boolean) => Promise<void>;
}

// Something that a test can wait for again and again.
export const bell = (): Bell => {
  let wake = Promise.withResolvers<void>();
  const until: Bell['until'] = async (holds) => {
    if (holds()) return;
    await wake.promise;
    await until(holds);
  };
  const ring = (): void => {
    wake.resolve();
    wake = Promise.withResolvers();
  };
  return { ring, until };
};
