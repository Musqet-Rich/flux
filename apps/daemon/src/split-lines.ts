import { StringDecoder } from 'node:string_decoder';

// An agent's stdout as JSON lines, split at LF alone (a trailing CR dropped, blank lines skipped).
// `node:readline` also splits at U+2028 and U+2029, which JSON leaves raw inside a string, so a
// line carrying one arrived as fragments no parser took (architecture.md § Harness traps). The
// decoder keeps a multi-byte character split across chunks whole.
export const splitLines = (onLine: (line: string) => void): ((chunk: Buffer) => void) => {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  return (chunk) => {
    buffer += decoder.write(chunk);
    let end = buffer.indexOf('\n');
    while (end !== -1) {
      const line = buffer.slice(0, end).replace(/\r$/u, '');
      buffer = buffer.slice(end + 1);
      if (line.trim() !== '') onLine(line);
      end = buffer.indexOf('\n');
    }
  };
};
