export interface AddressLimits {
  // Counts one connection. Gives what to call when it is closed, or nothing if it is refused.
  admit: (address: string) => (() => void) | undefined;
  // How many addresses it knows at the moment.
  size: () => number;
}

export interface AddressLimitsOptions {
  perMinute: number;
  // How many may be open at the same time. Without it one address could slowly open connections
  // until the relay has none left for anybody else.
  open: number;
  now?: () => number;
}

const minute = 60_000;

// The counts of new connections are thrown away together once a minute, so the relay keeps no
// addresses and a flood of them costs no search.
export const createAddressLimits = (options: AddressLimitsOptions): AddressLimits => {
  const now = options.now ?? ((): number => performance.now());
  const recent = new Map<string, number>();
  const open = new Map<string, number>();
  let since = now();

  const release = (address: string): void => {
    const left = (open.get(address) ?? 0) - 1;
    if (left > 0) open.set(address, left);
    else open.delete(address);
  };

  const admit = (address: string): (() => void) | undefined => {
    if (now() - since >= minute) {
      recent.clear();
      since = now();
    }
    const count = (recent.get(address) ?? 0) + 1;
    if (count > options.perMinute) return undefined;
    const held = open.get(address) ?? 0;
    if (held >= options.open) return undefined;
    recent.set(address, count);
    open.set(address, held + 1);
    return () => {
      release(address);
    };
  };

  return { admit, size: () => new Set([...recent.keys(), ...open.keys()]).size };
};
