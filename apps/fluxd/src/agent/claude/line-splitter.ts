export interface LineSplitter {
  readonly push: (chunk: string) => void;
  // What came after the last end of a line.
  readonly rest: () => string;
}

// Cuts a stream into lines and calls `onLine` for each. A line over `limit` characters is thrown
// away as it comes in, so a runaway process cannot fill the memory, and `onTooLong` is called
// once for it. A last line without its end is not given: it may be a cut one.
export const lineSplitter = (
  limit: number,
  onLine: (line: string) => void,
  onTooLong: () => void,
): LineSplitter => {
  let parts: string[] = [];
  let length = 0;
  let skipping = false;

  const add = (piece: string): void => {
    if (skipping) return;
    length += piece.length;
    if (length > limit) {
      skipping = true;
      parts = [];
      onTooLong();
      return;
    }
    parts.push(piece);
  };

  const finish = (): void => {
    const line = parts.join('');
    const whole = !skipping;
    parts = [];
    length = 0;
    skipping = false;
    if (whole && line.trim() !== '') onLine(line);
  };

  return {
    push: (chunk) => {
      const pieces = chunk.split('\n');
      const rest = pieces.pop();
      for (const piece of pieces) {
        add(piece);
        finish();
      }
      if (rest !== undefined && rest !== '') add(rest);
    },
    rest: () => parts.join(''),
  };
};
