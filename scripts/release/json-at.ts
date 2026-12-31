// The value at this path of something that was read from JSON, or `undefined` if there is none.
export const jsonAt = (from: unknown, ...path: readonly string[]): unknown =>
  path.reduce<unknown>(
    (at, key) =>
      typeof at === 'object' && at !== null && Object.hasOwn(at, key)
        ? Reflect.get(at, key)
        : undefined,
    from,
  );
