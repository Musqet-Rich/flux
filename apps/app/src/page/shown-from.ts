// The first one from `at` on that is shown. An empty one is not (`styles/chat.css`), and has no place.
export const shownFrom = (children: HTMLCollection, at: number): number => {
  let shown = at;
  while (children[shown]?.hasChildNodes() === false) shown += 1;
  return shown;
};
