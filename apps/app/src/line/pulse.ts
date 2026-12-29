export interface PulseParts {
  // Nothing has been said for a while, so something is to be.
  say: () => void;
  // The other side has been silent for too long.
  over: () => void;
}

const second = 1000;
const lookEvery = 5 * second;
// The box gives up after 75 seconds of silence, and wants something every 30 (2-messages-versions,
// 2.3). A browser lets the timers of a hidden page run once a minute only, so there is some room.
const sayAfter = 20 * second;
const mostSilence = 75 * second;
// While the line is being opened, each step has an answer that is due at once.
const mostSilenceBefore = 20 * second;
// After the page was away. A box that lives has said something in this time.
const mostSilenceOnReturn = 35 * second;

// Whether a line still lives, by what is heard on it. It goes by the clock and not by counting,
// since the timers of a phone that sleeps stand still.
export class Pulse {
  readonly #parts: PulseParts;
  readonly #timer: ReturnType<typeof setInterval>;
  #heardAt = Date.now();
  #saidAt = Date.now();
  #most = mostSilenceBefore;
  #isUp = false;

  constructor(parts: PulseParts) {
    this.#parts = parts;
    this.#timer = setInterval(() => {
      this.#look();
    }, lookEvery);
  }

  up(): void {
    this.#isUp = true;
    this.heard();
  }

  // Something came that only the other side can have sent, or one step of opening is done.
  heard(): void {
    this.#heardAt = Date.now();
    this.#most = this.#isUp ? mostSilence : mostSilenceBefore;
    // Here too, as in a hidden page this comes when the timer does not.
    this.#speak();
  }

  said(): void {
    this.#saidAt = Date.now();
  }

  // The page is looked at again.
  returned(): void {
    this.#most = Math.min(this.#most, mostSilenceOnReturn);
    this.#look();
  }

  stop(): void {
    clearInterval(this.#timer);
  }

  #look(): void {
    // A clock that was set back would hide the silence for as long.
    this.#heardAt = Math.min(this.#heardAt, Date.now());
    this.#saidAt = Math.min(this.#saidAt, Date.now());
    if (Date.now() - this.#heardAt >= this.#most) this.#parts.over();
    else this.#speak();
  }

  #speak(): void {
    if (this.#isUp && Date.now() - this.#saidAt >= sayAfter) this.#parts.say();
  }
}
