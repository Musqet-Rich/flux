import { firstAt } from './first-at.ts';

// An empty one is not shown (`styles/chat.css`), so it has no place. The first shown one from `at` on.
const shownFrom = (children: HTMLCollection, at: number): number => {
  let shown = at;
  while (children[shown]?.hasChildNodes() === false) shown += 1;
  return shown;
};

// Of what is in `column`, the one to keep in its place while the operator reads below `line`. The
// first in sight is cut by that line. A message there may get its real size only now (`.item` in
// `styles/chat.css`) and has to grow upwards, so the one below it is held. What asks for older ones
// has to go up as well. What is being written grows downwards, and is held itself, and so is the
// oldest message once it is seen from its start.
export const whatIsRead = (
  { children }: Element,
  line: number,
  isAtStart: boolean,
): Element | undefined => {
  const endOf = (at: number): number =>
    children[shownFrom(children, at)]?.getBoundingClientRect().bottom ?? Infinity;
  const at = shownFrom(children, firstAt(children.length, endOf, line) ?? children.length);
  const first = children[at];
  const is = (name: string): boolean => first?.classList.contains(name) === true;
  const growsUp = is('older') || (is('item') && !isAtStart);
  return (growsUp ? children[shownFrom(children, at + 1)] : undefined) ?? first;
};
