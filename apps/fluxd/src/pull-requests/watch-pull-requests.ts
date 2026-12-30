import type { PullRequest, PullRequestTrouble } from '@flux/protocol';

import type { Github, NoAnswer } from './open-github.ts';
import { pullRequestId } from './pull-request-id.ts';
import { watchedSessions } from './watched-sessions.ts';
import { type WriteSeenParts, writeSeen } from './write-seen.ts';

export interface PullRequestWatchParts extends WriteSeenParts {
  readonly github: Github;
}

type Change = Partial<PullRequest>;

const minute = 60_000;
// The answer has to stay small enough for GitHub, which 25 surely is.
const atOnce = 25;
// Of GitHub's budget for an hour, which is the person's own: so much is left for them.
const spared = 200;
const longest = 30 * minute;
const atLimit = 15 * minute;
// Somebody may be putting it right at this moment, and it costs GitHub little or nothing.
const untilPutRight = 5 * minute;
// So often in a row it goes wrong, which is half an hour, before the person is told.
const often = 5;

const waitAfter = (why: NoAnswer, failures: number): number => {
  const more = Math.min(minute * 2 ** failures, longest);
  if (why === 'limited') return Math.max(more, atLimit);
  return why === 'no_answer' ? more : Math.min(more, untilPutRight);
};

const troubleOf = (why: NoAnswer, failures: number): PullRequestTrouble | undefined => {
  if (why === 'no_program' || why === 'signed_out') return why;
  return failures >= often ? 'no_answer' : undefined;
};

// One trouble can follow another. What was last seen is as old as the first of them.
const inTrouble = (trouble: PullRequestTrouble, since: number, before: PullRequest): Change => ({
  trouble,
  troubleSince: (before.trouble ? before.troubleSince : undefined) ?? since,
});

// Each once, also if two sessions have it.
const openOnes = (parts: PullRequestWatchParts, withRefused: boolean): string[] => {
  const all = watchedSessions(parts.log, parts.box)
    .flatMap(({ pullRequests }) => pullRequests)
    .filter(({ id, state }) => state === 'open' && pullRequestId.parts(id) !== undefined)
    .filter(({ trouble }) => withRefused || trouble !== 'refused')
    .map(({ id }) => id);
  return all.filter((id, at) => all.findIndex((one) => pullRequestId.isSame(one, id)) === at);
};

class PullRequestWatch {
  readonly #parts: PullRequestWatchParts;
  #isOver = false;
  #running: Promise<void> | undefined;
  #failures = 0;
  #failingSince: number | undefined;
  // Not before these times. Those that GitHub refused are asked for less often.
  #next = 0;
  #nextRefused = 0;

  constructor(parts: PullRequestWatchParts) {
    this.#parts = parts;
  }

  // Asks if something is open and it is time. A clock calls it, so whatever goes wrong is told and
  // never thrown: that would end fluxd.
  look(): void {
    const { now, fault } = this.#parts;
    if (this.#isOver || this.#running || now() < this.#next) return;
    this.#running = this.#lookNow()
      .catch(fault)
      .finally(() => {
        this.#running = undefined;
      });
  }

  async close(): Promise<void> {
    this.#isOver = true;
    this.#parts.github.close();
    await this.#running;
  }

  async #lookNow(): Promise<void> {
    const { now } = this.#parts;
    const withRefused = now() >= this.#nextRefused;
    const ids = openOnes(this.#parts, withRefused);
    if (ids.length === 0) return;
    if (withRefused) this.#nextRefused = now() + longest;
    await this.#ask(ids);
  }

  // One question after the other, and none after one that went wrong or found little budget left.
  async #ask(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const some = ids.slice(0, atOnce);
    const answer = await this.#parts.github.ask(some);
    if (this.#isOver) return;
    if (typeof answer === 'string') {
      this.#failed(answer, ids);
      return;
    }
    this.#failures = 0;
    this.#failingSince = undefined;
    const at = this.#parts.now();
    writeSeen(this.#parts, some, (id, before) => {
      const seen = answer.seen.get(id);
      if (seen) return { ...seen, trouble: null, troubleSince: null };
      return answer.refused.has(id) ? inTrouble('refused', at, before) : undefined;
    });
    if (answer.left && answer.left.questions < spared) this.#next = answer.left.until + 1000;
    else await this.#ask(ids.slice(atOnce));
  }

  #failed(why: NoAnswer, ids: readonly string[]): void {
    this.#failures += 1;
    const at = this.#parts.now();
    const since = (this.#failingSince ??= at);
    this.#next = at + waitAfter(why, this.#failures);
    const trouble = troubleOf(why, this.#failures);
    if (trouble) writeSeen(this.#parts, ids, (_, before) => inTrouble(trouble, since, before));
  }
}

// Watches the open pull requests of all sessions of this box, with one question to GitHub for all of
// them, and writes what is new into the state of each session. What the log says is what was last
// seen, so nothing is told twice, also not after a restart. Gives what ends it, and resolves once
// nothing runs any more.
export const watchPullRequests = (parts: PullRequestWatchParts): (() => Promise<void>) => {
  const watch = new PullRequestWatch(parts);
  const look = (): void => {
    watch.look();
  };
  look();
  const clock = setInterval(look, minute);
  return async () => {
    clearInterval(clock);
    await watch.close();
  };
};
