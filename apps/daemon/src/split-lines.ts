import { StringDecoder } from 'node:string_decoder';

// An agent's stdout as JSON lines, split at LF alone (a trailing CR dropped, blank lines skipped).
// `node:readline` also splits at U+2028 and U+2029, which JSON leaves raw inside a string, so a
// line carrying one arrived as fragments no parser took (architecture.md § Harness traps). The
// decoder keeps a multi-byte character split across chunks whole. `end` (the stream's own end)
// hands on a last line that came with no LF after it.
interface LineSplitter {
  write: (chunk: Buffer) => void;
  end: () => void;
}

export const splitLines = (onLine: (line: string) => void): LineSplitter => {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  const emit = (raw: string): void => {
    const line = raw.replace(/\r$/u, '');
    if (line.trim() !== '') onLine(line);
  };
  return {
    write: (chunk) => {
      buffer += decoder.write(chunk);
      let end = buffer.indexOf('\n');
      while (end !== -1) {
        emit(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        end = buffer.indexOf('\n');
      }
    },
    end: () => {
      const rest = buffer + decoder.end();
      buffer = '';
      emit(rest);
    },
  };
};
