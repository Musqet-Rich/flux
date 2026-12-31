// One after the other, each once the one before it is over.
export const inTurn = async <T, R>(
  all: readonly T[],
  act: (one: T, at: number) => Promise<R>,
  at = 0,
): Promise<R[]> => {
  const [one] = all.slice(at, at + 1);
  return one === undefined ? [] : [await act(one, at), ...(await inTurn(all, act, at + 1))];
};
