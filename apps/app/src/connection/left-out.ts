// The rows of one list that this app can make no sense of, by the id each of them has in `field`. A
// good row that comes later takes its id off again.
export class LeftOut {
  readonly #field: string;
  readonly #ids = new Set<string>();
  // Those without an id. Only a new list says that they are gone.
  #nameless = 0;

  constructor(field: string) {
    this.#field = field;
  }

  idOf(row: unknown): string | undefined {
    if (typeof row !== 'object' || row === null) return undefined;
    const id: unknown = Reflect.get(row, this.#field);
    return typeof id === 'string' ? id : undefined;
  }

  // Those of a new list, in place of all before.
  reset(rows: readonly unknown[]): void {
    this.#ids.clear();
    this.#nameless = 0;
    for (const row of rows) {
      const id = this.idOf(row);
      if (id === undefined) this.#nameless += 1;
      else this.#ids.add(id);
    }
  }

  add(id: string): void {
    this.#ids.add(id);
  }

  remove(id: string): void {
    this.#ids.delete(id);
  }

  count(): number {
    return this.#ids.size + this.#nameless;
  }
}
