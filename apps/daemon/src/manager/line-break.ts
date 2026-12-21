// Every line break a reader may honour (Unicode's mandatory breaks, as Python's `splitlines`
// takes them), not just `\n`: a payload's text is flattened or indented on each, so none can start
// a line that reads as one of the box's (whole-line.ts, manager-events.ts).
export const lineBreak = String.raw`\r\n?|[\n\v\f\x1c-\x1e\u0085\u2028\u2029]`;
