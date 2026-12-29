// What has come, in order, and waiting for what is to come. Not a test itself.
export class Inbox<T> {
  readonly all: T[] = [];
  readonly #waiting = new Set<() => void>();

  put(one: T): void {
    this.all.push(one);
    for (const look of this.#waiting) look();
  }

  // The first that fits, whether it is here already or comes later.
  wait<S extends T>(fits: (one: T) => one is S): Promise<S>;
  wait(fits?: (one: T) => boolean): Promise<T>;
  wait(fits: (one: T) => boolean = () => true): Promise<T> {
    return new Promise((resolve) => {
      const look = (): void => {
        const found = this.all.find((one) => fits(one));
        if (found === undefined) return;
        this.#waiting.delete(look);
        resolve(found);
      };
      this.#waiting.add(look);
      look();
    });
  }

  // Once so many have come.
  async count(many: number): Promise<T[]> {
    let seen = 0;
    if (this.all.length >= many) return this.all;
    await new Promise<void>((resolve) => {
      const look = (): void => {
        seen = this.all.length;
        if (seen < many) return;
        this.#waiting.delete(look);
        resolve();
      };
      this.#waiting.add(look);
    });
    return this.all;
  }
}
