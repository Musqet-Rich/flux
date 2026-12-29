// More than these are as good as all: an app that comes back loads what it has open afresh.
const most = 1000;

// The sessions in which something counted late, below what an app may have seen of its log. So an
// app that comes back and asks only for what is newer would never hear of it (1-log, 3.3). Until
// fluxd ends.
export class LateSessions {
  readonly #sessions = new Set<string>();
  #isAll = false;

  add(session: string): void {
    this.#sessions.add(session);
    if (this.#sessions.size > most) this.addAll();
  }

  addAll(): void {
    this.#isAll = true;
  }

  has(session: string): boolean {
    return this.#isAll || this.#sessions.has(session);
  }
}
