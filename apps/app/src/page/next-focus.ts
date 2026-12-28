// Which one of a row of things takes the focus when the one that had it (`at`) is gone: the next
// that is still there, or else the last before it.
export const nextFocus = <T extends { isConnected: boolean }>(
  all: readonly T[],
  at: number,
): T | undefined =>
  all.slice(at + 1).find((one) => one.isConnected) ??
  all.slice(0, Math.max(at, 0)).findLast((one) => one.isConnected);
