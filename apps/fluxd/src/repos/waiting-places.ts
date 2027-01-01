import type { Place } from './open-looks.ts';

// What one search has yet to look at, the nearest first, and by the folder right below the top.
export class WaitingPlaces {
  // By their depth, then by their tree. No list is empty.
  readonly #places: readonly Map<string, Place[]>[];

  constructor(deepest: number) {
    this.#places = Array.from({ length: deepest + 1 }, () => new Map<string, Place[]>());
  }

  add(place: Place): void {
    const trees = this.#places[place.depth];
    const places = trees?.get(place.tree);
    if (places) places.push(place);
    else trees?.set(place.tree, [place]);
  }

  take({ depth, tree }: Place): void {
    const trees = this.#places[depth];
    const places = trees?.get(tree);
    places?.shift();
    if (places?.length === 0) trees?.delete(tree);
  }

  // The nearest one that this is true of. It is asked once for each depth and tree, until it is.
  nearest(isRight: (place: Place) => boolean): Place | undefined {
    for (const trees of this.#places) {
      for (const [place] of trees.values()) if (place !== undefined && isRight(place)) return place;
    }
    return undefined;
  }

  get isEmpty(): boolean {
    return this.#places.every((trees) => trees.size === 0);
  }

  hasOtherThan(tree: string): boolean {
    return this.#places.some((trees) => trees.size > (trees.has(tree) ? 1 : 0));
  }
}
