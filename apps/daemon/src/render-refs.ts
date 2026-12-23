import type { CodeRef } from '@flux/protocol';

// Renders the review comments sent with a user message into the text the agent sees (protocol.md
// § 5, Rules), in order: each one's words as a `>` block headed by its path and line range, then
// the code it is about as a fenced block with the same path and range.

const wholeFileLimit = 200;

// A review comment as the agent is sent it: the code it is on, and the operator's words.
export interface RefComment {
  ref: CodeRef;
  text: string;
}

const place = (ref: CodeRef): string =>
  ref.range === undefined ? ref.path : `${ref.path}:${ref.range.startLine}-${ref.range.endLine}`;

// Longer than any run of backticks in the code, so the code cannot close its own block and run
// into the next comment.
const ticks = (body: string): string => {
  const runs = [...body.matchAll(/`{3,}/gu)].map(([run]) => run.length);
  return '`'.repeat(Math.max(3, ...runs.map((n) => n + 1)));
};

const fence = (ref: CodeRef, lines: string[]): string => {
  const body = lines.length === 0 ? '' : `${lines.join('\n')}\n`;
  const mark = ticks(body);
  return `${mark}${place(ref)}\n${body}${mark}`;
};

const slice = (content: string, ref: CodeRef): string[] => {
  const all = content.split('\n');
  if (ref.range === undefined) return all.slice(0, wholeFileLimit);
  return all.slice(ref.range.startLine - 1, ref.range.endLine);
};

const words = ({ ref, text }: RefComment): string[] => {
  const said = text.trim();
  if (said === '') return [];
  const quoted = said.split('\n').map((line) => (line === '' ? '>' : `> ${line}`));
  return [`My comment on ${place(ref)}:`, quoted.join('\n')];
};

// `contents[i]` is the file behind `comments[i]`, or null when it could not be read. A blank
// message leaves the comments to speak for themselves.
export const renderRefs = (
  text: string,
  comments: RefComment[],
  contents: (string | null)[],
): string => {
  if (comments.length === 0) return text;
  const blocks = comments.flatMap((comment, i) => {
    const content = contents[i] ?? null;
    const code = content === null ? ['(unavailable)'] : slice(content, comment.ref);
    return [...words(comment), fence(comment.ref, code)];
  });
  return [...(text.trim() === '' ? [] : [text]), ...blocks].join('\n\n');
};
