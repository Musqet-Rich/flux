// What is asked can change under a finger, and a second tap can hit what has just come. So a tap
// counts only if what it is about was in sight for a while, both when the finger went down and when
// it was lifted. The buttons themselves stay as they are: one that is switched off and on would lose
// the focus, and be read out again.
export class SettledTap {
  readonly #now: () => number;
  #shown = '';
  #since = Number.POSITIVE_INFINITY;
  // What was in sight when the finger went down, or `null` if it was too new. Without a finger, as
  // from a keyboard or a screen reader, there is none.
  #pressed: string | null | undefined;

  constructor(now: () => number = () => performance.now()) {
    this.#now = now;
  }

  // Something else is asked now.
  readonly appeared = (shown: string): void => {
    this.#shown = shown;
    this.#since = this.#now();
  };

  readonly press = (): void => {
    this.#pressed = this.#isSettled() ? this.#shown : null;
  };

  // The finger was taken away without a tap, or a key is used.
  readonly forget = (): void => {
    this.#pressed = undefined;
  };

  // Does it if this tap counts.
  readonly take = (act: () => void): void => {
    const pressed = this.#pressed === undefined ? this.#shown : this.#pressed;
    this.forget();
    if (this.#isSettled() && pressed === this.#shown) act();
  };

  #isSettled(): boolean {
    return this.#now() - this.#since >= 500;
  }
}
