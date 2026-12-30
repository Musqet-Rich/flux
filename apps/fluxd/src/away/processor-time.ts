import { type CpuInfo, cpus } from 'node:os';

// How long the processors of this computer have been there for, busy or idle, in milliseconds. It
// goes on as the wall clock does while the computer is awake. Nothing if the system does not say.
export const processorTime = (
  all: readonly Pick<CpuInfo, 'times'>[] = cpus(),
): number | undefined => {
  if (all.length === 0) return undefined;
  const sum = all.reduce((total, { times }) => {
    return total + times.user + times.nice + times.sys + times.idle + times.irq;
  }, 0);
  return sum / all.length;
};
