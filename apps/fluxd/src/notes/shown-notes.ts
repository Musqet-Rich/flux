import { firstOf } from './first-of.ts';

// In bytes, with the line that says that there is more (6-director, 2).
const most = 64 * 1024;

const cut = '\n[Cut here by Flux, which keeps the first 64 KB. The rest is in the file.]';
// What no text has. Each would also take six times its room in the log.
const noText = /[^\P{Cc}\t\n\r]/gu;

// What the log keeps of a file of notes, by its first bytes: one more than `shownNotes.most`, if it has them.
// What is not text is shown as well as it can be.
const textOf = (bytes: Uint8Array): string => {
  const text = new TextDecoder().decode(bytes).replaceAll(noText, '\uFFFD');
  if (bytes.length <= most && Buffer.byteLength(text) <= most) return text;
  const room = new Uint8Array(most - Buffer.byteLength(cut));
  // As many whole characters as fit.
  const { read } = new TextEncoder().encodeInto(text, room);
  return `${firstOf(text, read)}${cut}`;
};

export const shownNotes = { most, textOf };
