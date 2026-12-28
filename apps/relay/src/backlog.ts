export interface Waiter {
  address: string;
  // Everything that `giveUp` would free, as `frameCost` counts. What it would not free must be
  // counted for somebody else, or others are cut off in vain.
  waiting: number;
  // Closes it, and forgets that at once.
  giveUp: () => void;
}

export interface BacklogOptions {
  waitingPerAddress: number;
  waitingInRelay: number;
}

interface Address {
  total: number;
  waiters: Set<Waiter>;
}

const largest = <T>(all: Iterable<T>, sizeOf: (one: T) => number): T | undefined => {
  let found: T | undefined;
  for (const one of all) if (found === undefined || sizeOf(one) > sizeOf(found)) found = one;
  return found;
};

const sum = <T>(all: readonly T[], sizeOf: (one: T) => number): number =>
  all.reduce((total, one) => total + sizeOf(one), 0);

const nobody: Address = { total: 0, waiters: new Set() };

// All that waits in the relay, held under two ceilings: one for each address, so that no machine
// can use up what is there for everybody, and one for the relay.
export class Backlog {
  readonly #options: BacklogOptions;
  readonly #addresses = new Map<string, Address>();
  #total = 0;

  constructor(options: BacklogOptions) {
    this.#options = options;
  }

  get total(): number {
    return this.#total;
  }

  // Whom it knows at the moment.
  get size(): { addresses: number; waiters: number } {
    const waiters = [...this.#addresses.values()].map((address) => address.waiters.size);
    return { addresses: waiters.length, waiters: sum(waiters, (one) => one) };
  }

  add(waiter: Waiter, cost: number): void {
    const address = this.#addresses.get(waiter.address) ?? { total: 0, waiters: new Set() };
    this.#addresses.set(waiter.address, address);
    address.waiters.add(waiter);
    address.total += cost;
    waiter.waiting += cost;
    this.#total += cost;
  }

  remove(waiter: Waiter, cost: number): void {
    const address = this.#addresses.get(waiter.address);
    if (address === undefined) return;
    waiter.waiting -= cost;
    address.total -= cost;
    this.#total -= cost;
    if (waiter.waiting === 0) address.waiters.delete(waiter);
    if (address.waiters.size === 0) this.#addresses.delete(waiter.address);
  }

  // After `cost` was added for this one: gives up the largest waiters until both ceilings hold. At
  // the relay's it takes one of the address that has most, so that many small ones at one place do
  // not cost somebody else his connection. One that has nothing else waiting is spared.
  hold(newest: Waiter, cost: number): void {
    const kept = new Set(newest.waiting === cost ? [newest] : []);
    const own = (): Address[] => [this.#addresses.get(newest.address) ?? nobody];
    this.#bringUnder(this.#options.waitingPerAddress, kept, own);
    if (this.#total <= this.#options.waitingInRelay) return;
    this.#bringUnder(this.#options.waitingInRelay, kept, () => [...this.#addresses.values()]);
  }

  // Never `kept`, and nobody at all if that could not bring them under the ceiling.
  #bringUnder(ceiling: number, kept: Set<Waiter>, among: () => Address[]): void {
    for (;;) {
      const addresses = among();
      if (sum(addresses, ({ total }) => total) <= ceiling) return;
      const held = addresses.flatMap(({ waiters }) => [...waiters].filter((one) => kept.has(one)));
      if (sum(held, ({ waiting }) => waiting) > ceiling) return;
      const others = addresses.filter(({ waiters }) => [...waiters].some((one) => !kept.has(one)));
      const waiters = [...(largest(others, ({ total }) => total)?.waiters ?? [])];
      const most = largest(
        waiters.filter((one) => !kept.has(one)),
        ({ waiting }) => waiting,
      );
      if (most === undefined) return;
      kept.add(most);
      most.giveUp();
    }
  }
}
