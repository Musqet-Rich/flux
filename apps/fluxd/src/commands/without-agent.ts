import { backgroundGone } from '../session/background-gone.ts';
import { sayNoAgent } from '../session/say-no-agent.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';

const betweenTries = 30_000;

// What is done for the sessions that no agent of this box can run.
export class WithoutAgent {
  readonly #parts: SessionParts;
  // The end of what the last fluxd left of them.
  readonly #tidied = new Map<string, Promise<void>>();
  // Those for which that did not work, to be tried again.
  // With when that was.
  readonly #untidied = new Map<string, number>();

  constructor(parts: SessionParts) {
    this.#parts = parts;
  }

  // One of them is to go on.
  run(session: string): void {
    this.#endLeftovers(session);
    sayNoAgent(this.#parts, session);
  }

  // What went wrong may work now.
  again(): void {
    // What goes wrong once more is for the next time.
    for (const [session, at] of new Map(this.#untidied)) {
      // Each look reads all processes of the box, and every entry brings one.
      const waited = this.#parts.now() - at;
      if (waited >= 0 && waited < betweenTries) continue;
      this.#untidied.delete(session);
      this.#tidied.delete(session);
      this.#endLeftovers(session);
    }
  }

  // Once all that was begun is over.
  async over(): Promise<void> {
    await Promise.all(this.#tidied.values());
  }

  // An agent that still runs would work on where nobody hears or can stop it. Ending it takes no
  // agent. The turn stays open until a fluxd that has one can say what was read.
  #endLeftovers(session: string): void {
    if (this.#tidied.has(session) || !sessionLog(this.#parts, session).isOurs()) return;
    const end = async (): Promise<void> => {
      try {
        await this.#parts.endLeftovers(session);
        // Its agent may be to hear of that now, and nothing here runs it.
        if (backgroundGone(this.#parts, session)) sayNoAgent(this.#parts, session);
      } catch (error) {
        this.#untidied.set(session, this.#parts.now());
        this.#parts.trouble(error);
      }
    };
    this.#tidied.set(session, end());
  }
}
