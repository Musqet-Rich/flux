import type { PullRequest, PullRequestTrouble } from '@flux/protocol';

import { conflictNow } from './conflict-now.ts';
import type { Github, NoAnswer } from './open-github.ts';
import type { GithubAnswer } from './pull-request-answer.ts';
import { pullRequestId } from './pull-request-id.ts';
import type { Look, PullRequestLooks } from './pull-request-looks.ts';
import { waitNews, type WaitNews } from './wait-news.ts';
import { watchedSessions } from './watched-sessions.ts';
import { type WriteSeenParts, writeSeen } from './write-seen.ts';

export interface PullRequestWatchParts extends WriteSeenParts {
  readonly github: Github;
  // What it sees goes there, and it asks about those that somebody wants a look at there.
  readonly looks: PullRequestLooks;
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

const nothingMore = { tests: [], hasMore: false, hasConflicts: false };

const eachOnce = (all: readonly string[]): string[] =>
  all.filter((id, at) => all.findIndex((one) => pullRequestId.isSame(one, id)) === at);

const openOnes = (parts: PullRequestWatchParts, withRefused: boolean): string[] => {
  const all = watchedSessions(parts.log, parts.box)
    .flatMap(({ pullRequests }) => pullRequests)
    .filter(({ id, state }) => state === 'open' && pullRequestId.parts(id) !== undefined)
    .filter(({ trouble, waits }) => withRefused || waits || trouble !== 'refused')
    .map(({ id }) => id);
  // However many are wanted at once, they are one question more at most.
  return eachOnce([...eachOnce(parts.looks.wanted()).slice(0, atOnce), ...all]);
};

class PullRequestWatch {
  readonly #parts: PullRequestWatchParts;
  readonly #news: WaitNews;
  #isOver = false;
  #running: Promise<void> | undefined;
  #failures = 0;
  #failingSince: number | undefined;
  // Not before these times. Those that GitHub refused are asked for less often.
  #next = 0;
  #nextRefused = 0;
  #asked = -Infinity;

  constructor(parts: PullRequestWatchParts) {
    this.#parts = parts;
    this.#news = waitNews(parts.now);
  }

  // Asks if something is open and it is time. A clock calls it, so whatever goes wrong is told and
  // never thrown: that would end fluxd.
  look(): void {
    const { fault, looks } = this.#parts;
    if (this.#isOver || this.#running) return;
    this.#running = this.#lookNow()
      .catch((error: unknown) => {
        looks.answer('later');
        fault(error);
      })
      .finally(() => {
        this.#running = undefined;
      });
  }

  // Somebody wants a look at one that is not asked about yet. Gives back whether GitHub is asked at once: not
  // within a minute of the last, as that is how often GitHub is asked.
  lookFor(): boolean {
    const { now, looks } = this.#parts;
    if (this.#isOver || now() < this.#next) looks.answer('later');
    else if (!this.#running && now() - this.#asked >= minute) {
      this.look();
      return true;
    }
    return false;
  }

  async close(): Promise<void> {
    this.#isOver = true;
    this.#parts.looks.answer('later');
    this.#parts.github.close();
    await this.#running;
  }

  async #lookNow(): Promise<void> {
    const { now, looks } = this.#parts;
    writeSeen.endLeft(this.#parts);
    if (now() < this.#next) {
      looks.answer('later');
      // Else GitHub gives no answer, and that is told by itself.
      if (this.#failures === 0) this.#lookAtClock();
      return;
    }
    const withRefused = now() >= this.#nextRefused;
    const ids = openOnes(this.#parts, withRefused);
    if (ids.length === 0) return;
    if (withRefused) this.#nextRefused = now() + longest;
    const wanted = looks.wanted();
    await this.#ask(ids);
    // Little was left of the budget before their turn came.
    for (const id of wanted) looks.answer('later', id);
  }

  // For those that wait while GitHub is not to be asked.
  #lookAtClock(): void {
    const ids = openOnes(this.#parts, true);
    this.#write(ids, (now) => ({ now }));
  }

  #write(
    ids: readonly string[],
    seenOf: (before: PullRequest) => { now: PullRequest; came?: Look | PullRequestTrouble },
  ): void {
    writeSeen.write(this.#parts, ids, (before, session) => {
      const { now, ...came } = seenOf(before);
      const last = this.#parts.looks.last(before.id);
      return this.#news.of(session, before, now, { ...came, last });
    });
  }

  // One question after the other, and none after one that went wrong or found little budget left.
  async #ask(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const some = ids.slice(0, atOnce);
    const { github, now } = this.#parts;
    const askedAt = now();
    this.#asked = askedAt;
    const answer = await github.ask(some);
    if (this.#isOver) return;
    if (typeof answer === 'string') {
      this.#failed(answer, ids);
      return;
    }
    this.#failures = 0;
    this.#failingSince = undefined;
    this.#take(some, answer, askedAt);
    if (answer.left && answer.left.questions < spared) this.#next = answer.left.until + 1000;
    else await this.#ask(ids.slice(atOnce));
  }

  #take(ids: readonly string[], answer: GithubAnswer, at: number): void {
    const { looks, now } = this.#parts;
    const came = new Map(
      [...answer.seen].map(([id, seen]): [string, Look] => [
        id.toLowerCase(),
        { at, seen, details: answer.details.get(id) ?? nothingMore },
      ]),
    );
    const refused = new Set([...answer.refused].map((id) => id.toLowerCase()));
    this.#write(ids, (before) => {
      const id = before.id.toLowerCase();
      const look = came.get(id);
      if (look) {
        const conflict = conflictNow(before, look);
        const seen = { ...before, ...look.seen, conflict, trouble: null, troubleSince: null };
        return { now: seen, came: look };
      }
      return refused.has(id)
        ? { now: { ...before, ...inTrouble('refused', now(), before) }, came: 'refused' }
        : { now: before };
    });
    // Whoever waits for one of these acts on it, so what is written of them comes first.
    for (const id of ids) {
      const look = came.get(id.toLowerCase());
      if (look) looks.keep(id, look);
      else looks.answer(refused.has(id.toLowerCase()) ? 'refused' : 'no_answer', id);
    }
  }

  #failed(why: NoAnswer, ids: readonly string[]): void {
    this.#failures += 1;
    const at = this.#parts.now();
    const since = (this.#failingSince ??= at);
    this.#next = at + waitAfter(why, this.#failures);
    const trouble = troubleOf(why, this.#failures);
    if (trouble) {
      this.#write(ids, (before) => ({
        now: { ...before, ...inTrouble(trouble, since, before) },
        came: trouble,
      }));
    }
    this.#parts.looks.answer(why);
  }
}

// Watches the open pull requests of all sessions of this box, with one question to GitHub for all of
// them, writes what is new into the state of each session, and tells those that wait for one what became
// of it. What the log says is what was last
// seen, so nothing is told twice, also not after a restart. Gives what ends it, and resolves once
// nothing runs any more.
export const watchPullRequests = (parts: PullRequestWatchParts): (() => Promise<void>) => {
  const watch = new PullRequestWatch(parts);
  const look = (): void => {
    watch.look();
  };
  look();
  let clock = setInterval(look, minute);
  parts.looks.onAsked(() => {
    if (!watch.lookFor()) return;
    // The next one is a minute after this.
    clearInterval(clock);
    clock = setInterval(look, minute);
  });
  return async () => {
    clearInterval(clock);
    await watch.close();
  };
};
