// Does a step with each, so many at once, and gives what came of them in their order.
export const inBatches = async <T, R>(
  items: readonly T[],
  atOnce: number,
  step: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results = new Map<number, R>();
  const waiting = items.entries();
  const work = async (): Promise<void> => {
    const { value, done } = waiting.next();
    if (done === true) return;
    const [at, item] = value;
    results.set(at, await step(item));
    await work();
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, () => work()));
  return [...results].toSorted(([a], [b]) => a - b).map(([, result]) => result);
};
