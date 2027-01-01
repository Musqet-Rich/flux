// Makes macros of its own, or puts its argument in more than once: twelve of these in one another make
// hundreds of thousands of elements.
const refused =
  /\\(?:def|gdef|edef|xdef|let|futurelet|global|long|newcommand|renewcommand|providecommand|cancelto|llap|mathllap|equilibriumLeft|equilibriumRight)(?![A-Za-z@])/u;
const bracket = /\\(?:begin|left)(?![A-Za-z@])|[{[(]|(?<end>\\(?:end|right)(?![A-Za-z@])|[}\])])/gu;
const newRow = /\\\\|\\(?:cr|newline)(?![A-Za-z@])/u;

const longest = 2000;
const deepest = 30;
const mostCells = 10_000;

const isTooDeep = (tex: string): boolean => {
  let depth = 0;
  for (const { groups } of tex.matchAll(bracket)) {
    depth = groups?.['end'] === undefined ? depth + 1 : Math.max(0, depth - 1);
    if (depth > deepest) return true;
  }
  return false;
};

// What drawing a formula costs, in about the number of elements it may make, or nothing if that is too
// much. Said before Temml sees it, since Temml cannot be stopped, and by the text alone, so that it is
// the same on every device.
export const mathsCost = (tex: string): number | undefined => {
  if (tex.length > longest || refused.test(tex) || isTooDeep(tex)) return undefined;
  // Each row is filled up to the longest.
  const cells = tex.split('&').length * tex.split(newRow).length;
  return cells > mostCells ? undefined : Math.max(3 * tex.length + 10, cells);
};
