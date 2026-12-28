// The first of `count` things in a column that ends below `line`, if any does. `endOf` is asked for
// a few of them only, however many there are.
export const firstAt = (
  count: number,
  endOf: (at: number) => number,
  line: number,
): number | undefined => {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (endOf(middle) > line) high = middle;
    else low = middle + 1;
  }
  return low < count ? low : undefined;
};
