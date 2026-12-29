export type InTurn = <T>(name: string, step: () => Promise<T>) => Promise<T>;

// Does the steps of one name one after the other, and those of others beside them.
export const inTurn = (): InTurn => {
  const last = new Map<string, Promise<unknown>>();
  return async (name, step) => {
    const before = last.get(name);
    const mine = (async (): ReturnType<typeof step> => {
      await before?.catch(() => {});
      return step();
    })();
    last.set(name, mine);
    try {
      return await mine;
    } finally {
      if (last.get(name) === mine) last.delete(name);
    }
  };
};
