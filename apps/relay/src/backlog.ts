export interface Waiter {
  address: string;
  // Everything that waits because of this one, from it and for it, as `frameCost` counts.
  waiting: number;
  // Closes it, and forgets what waits from it and for it.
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
    return { addresses: waiters.length, waiters: waiters.reduce((sum, one) => sum + one, 0) };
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

  // Gives up the largest waiters until both ceilings hold. At the relay's it takes one of the
  // address that has most, so that many small ones at one place do not cost somebody else his
  // connection. Never `spared`: the one that has nothing waiting but what has just come for it.
  hold(name: string, spared?: Waiter): void {
    const given = new Set([spared]);
    const giveUp = (address: Address | undefined): boolean => {
      const waiters = [...(address?.waiters ?? [])].filter((waiter) => !given.has(waiter));
      const most = largest(waiters, (waiter) => waiter.waiting);
      if (most === undefined) return false;
      given.add(most);
      most.giveUp();
      return true;
    };
    while (
      (this.#addresses.get(name)?.total ?? 0) > this.#options.waitingPerAddress &&
      giveUp(this.#addresses.get(name))
    );
    while (this.#total > this.#options.waitingInRelay) {
      const others = [...this.#addresses.values()].filter((address) =>
        [...address.waiters].some((waiter) => !given.has(waiter)),
      );
      if (!giveUp(largest(others, (address) => address.total))) return;
    }
  }
}
