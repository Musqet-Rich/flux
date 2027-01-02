import type { ToolDetail } from '@flux/protocol';

import type { SoFar } from '../files/file-so-far.ts';

export type ListedTool = Pick<ToolDetail, 'id' | 'name' | 'title' | 'state'>;

const scrolled = (act: HTMLElement): HTMLElement[] => [
  ...act.querySelectorAll<HTMLElement>('.lines'),
];

// Which steps are open in one chat. A place is a turn, or a turn and the id of a tool with a space between.
// When a turn ends, its steps go from the running turn to the line in the log. This hands over what was open,
// what was loaded and where the keyboard was, in one and the same drawing. What was loaded is held here only
// for as long as it is shown.
export class OpenSteps {
  readonly #open = new Set<string>();
  readonly #tools = new Map<string, readonly ListedTool[]>();
  readonly #texts = new Map<string, SoFar>();
  readonly #tops = new Map<string, readonly number[]>();
  // Where the keyboard was in steps that went.
  #left: string | undefined;

  isOpen(place: string): boolean {
    return this.#open.has(place);
  }

  pressed(place: string, isOpen: boolean): void {
    this.#left = undefined;
    if (isOpen) {
      this.#open.add(place);
      return;
    }
    for (const one of this.#open) if (this.#isIn(one, place)) this.#open.delete(one);
  }

  // The tools of a turn that runs, for as long as they are shown.
  showTools(turn: string, tools: readonly ListedTool[]): () => void {
    this.#tools.set(turn, tools);
    return () => {
      this.#tools.delete(turn);
    };
  }

  tools(turn: string): readonly ListedTool[] | undefined {
    return this.#tools.get(turn);
  }

  // The text of a tool, for as long as it is shown.
  showText(place: string, said: SoFar): () => void {
    this.#texts.set(place, said);
    return () => {
      this.#texts.delete(place);
    };
  }

  text(place: string): SoFar | undefined {
    return this.#texts.get(place);
  }

  // `act` is there for these steps from now on. Gives back what to do when it goes.
  drawn(place: string, act: HTMLElement): () => void {
    this.#goOn(place, act);
    return () => {
      if (act.contains(document.activeElement)) {
        this.#left = place;
        // Only what comes in the same drawing may take it. Later it would be pulled from where it is by then.
        queueMicrotask(() => {
          this.#left = undefined;
        });
      }
      if (this.#texts.has(place)) {
        this.#tops.set(
          place,
          scrolled(act).map(({ scrollTop }) => scrollTop),
        );
      }
    };
  }

  #goOn(place: string, act: HTMLElement): void {
    const tops = this.#tops.get(place);
    this.#tops.delete(place);
    if (tops) for (const [at, one] of scrolled(act).entries()) one.scrollTop = tops[at] ?? 0;
    // A tool is drawn before the list it is in, so the list takes it only if the tool is not there.
    if (this.#left === undefined || !this.#isIn(this.#left, place)) return;
    this.#left = undefined;
    if (document.activeElement !== document.body) return;
    act.querySelector('button')?.focus({ preventScroll: true });
  }

  #isIn(one: string, place: string): boolean {
    return one === place || one.startsWith(`${place} `);
  }
}
