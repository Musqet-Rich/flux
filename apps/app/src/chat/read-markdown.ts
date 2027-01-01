import type { Token, Tokens } from 'marked';

import { decodeEntities } from './decode-entities.ts';
import { isMarkedToken } from './is-marked-token.ts';
import { isMathsToken } from './is-maths-token.ts';
import { lexMarkdown } from './lex-markdown.ts';
import type { Block, Cell, Inline, MarkdownPart, Writer } from './markdown-tree.ts';
import { readInline } from './read-inline.ts';
import { readMaths } from './read-maths.ts';
import type { ReadLimits } from './read-limits.ts';
import { readLimits } from './read-limits.ts';
import { textSpans } from './text-spans.ts';

interface Place {
  limits: ReadLimits;
  depth: number;
  by: Writer;
}

const plain = (text: string): Block => ({
  kind: 'words',
  inside: textSpans(text).map(({ text: span, link, leadsTo }): Inline => {
    const words = { kind: 'text', text: span } as const;
    return link === undefined ? words : { kind: 'link', href: link, leadsTo, inside: [words] };
  }),
});

const row = (cells: readonly Tokens.TableCell[], place: Place): readonly Cell[] =>
  cells.map(({ align, tokens }) => ({
    align: align ?? undefined,
    inside: readInline(tokens, place),
  }));

// The box of a thing to do comes before the line it belongs to.
const readItem = (tokens: readonly Token[], place: Place): readonly Block[] => {
  const [box, line, ...others] = tokens;
  if (box?.type !== 'checkbox' || line?.type !== 'text') return readBlocks(tokens, place);
  const inside = readInline([box, line], { ...place, depth: place.depth + 1 });
  return [{ kind: 'words', inside }, ...readBlocks(others, place)];
};

// As many digits as Markdown takes for a number.
const typedNumber = /^ *(\d{1,9})[.)]/u;

// A person who types 1 and 3 means 3. What an agent writes counts up, as Markdown has it.
const list = ({ ordered, start, items }: Tokens.List, place: Place): Block => ({
  kind: 'list',
  start: ordered ? Number(start) : undefined,
  ...(ordered &&
    place.by === 'person' && {
      numbers: items.map(({ raw }, at) => Number(typedNumber.exec(raw)?.[1] ?? Number(start) + at)),
    }),
  items: items.map(({ tokens }) => readItem(tokens, place)),
});

const table = ({ header, rows }: Tokens.Table, place: Place): Block => ({
  kind: 'table',
  head: row(header, place),
  rows: rows.map((cells) => row(cells, place)),
});

const code = ({ lang, text }: Tokens.Code): Block => {
  const [language = ''] = decodeEntities(lang ?? '').split(/\s/u);
  return { kind: 'code', language, text };
};

const read = (token: Token, { limits, depth, by }: Place): Block | undefined => {
  limits.draw(depth);
  if (isMathsToken(token)) return readMaths(token, limits) ?? plain(token.raw.trimEnd());
  if (!isMarkedToken(token)) return plain(token.raw);
  const place = { limits, depth: depth + 1, by };
  switch (token.type) {
    case 'space':
      return undefined;
    case 'hr':
      return { kind: 'divider' };
    case 'code':
      return code(token);
    case 'heading':
      return { kind: 'heading', depth: token.depth, inside: readInline(token.tokens, place) };
    case 'blockquote':
      return { kind: 'quote', inside: readBlocks(token.tokens, place) };
    case 'list':
      return list(token, place);
    case 'table':
      return table(token, place);
    case 'paragraph':
      return { kind: 'words', inside: readInline(token.tokens, place) };
    // The address that `[1]` stands for: nothing that was written is left out.
    case 'def':
      return plain(token.raw);
    // Only the first of these comes outside a line.
    case 'text':
    case 'checkbox':
    case 'br':
    case 'codespan':
    case 'del':
    case 'em':
    case 'escape':
    case 'html':
    case 'image':
    case 'link':
    case 'list_item':
    case 'strong':
      return { kind: 'words', inside: readInline([token], place) };
    default:
      return token satisfies never;
  }
};

const second = /^ *2[.)]/u;

// `1.` for an item that is not followed by a `2.`, as agents write it for each step when there is
// code between them. A list that counts for itself is another one.
const mayGoOn = (token: Token): boolean =>
  isMarkedToken(token) &&
  token.type === 'list' &&
  token.start === 1 &&
  !second.test(token.items[1]?.raw ?? '');

// Agents often begin again at 1 after a block of code between two steps. Any other number is kept, and
// so are all that a person typed.
const numbered = (): ((block: Block, token: Token) => Block) => {
  let last = 0;
  let isAfterCode = false;
  return (block, token) => {
    if (block.kind === 'code') {
      isAfterCode = true;
      return block;
    }
    const goesOn = isAfterCode;
    isAfterCode = false;
    if (block.kind !== 'list' || block.start === undefined || block.numbers !== undefined) {
      last = 0;
      return block;
    }
    const start = goesOn && last > 0 && mayGoOn(token) ? last + 1 : block.start;
    last = start + block.items.length - 1;
    return { ...block, start };
  };
};

const readBlocks = (tokens: readonly Token[], place: Place): readonly Block[] => {
  const number = numbered();
  return tokens.flatMap((token) => {
    const block = read(token, place);
    return block === undefined ? [] : [number(block, token)];
  });
};

const readParts = (text: string, limits: ReadLimits, by: Writer): readonly MarkdownPart[] => {
  const tokens = lexMarkdown(text, limits, by);
  // An address given at the end changes what `[1]` is before it.
  const links = JSON.stringify(tokens.links);
  const number = numbered();
  return tokens.flatMap((token) => {
    const made = read(token, { limits, depth: 0, by });
    if (made === undefined) return [];
    const block = number(made, token);
    const start = block.kind === 'list' ? String(block.start) : '';
    return [{ mark: `${start} ${token.raw}`, links, block }];
  });
};

// A message in Markdown, or nothing if it cannot be read: then it is shown as it was written.
export const readMarkdown = (
  text: string,
  limits = readLimits('whole'),
  by: Writer = 'agent',
): readonly MarkdownPart[] | undefined => {
  try {
    return readParts(text, limits, by);
  } catch {
    // Too much of it, or nested so deep that the reader ran out of room.
    return undefined;
  }
};
