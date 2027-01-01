import type { Token, Tokens } from 'marked';

import { decodeEntities } from './decode-entities.ts';
import { isMarkedToken } from './is-marked-token.ts';
import { leadsTo } from './leads-to.ts';
import type { Inline } from './markdown-tree.ts';
import { isMathsToken } from './is-maths-token.ts';
import { readMaths } from './read-maths.ts';
import type { ReadLimits } from './read-limits.ts';
import { safeLink } from './safe-link.ts';
import { unturned } from './unturned.ts';

interface Place {
  limits: ReadLimits;
  depth: number;
  // A link cannot be inside another.
  isInLink?: boolean;
}

const textOf = (inside: readonly Inline[]): string =>
  inside
    .map((one) => {
      if ('text' in one) return one.text;
      if ('raw' in one) return one.raw;
      return 'inside' in one ? textOf(one.inside) : '';
    })
    .join('');

const unturnedAll = (inside: readonly Inline[]): readonly Inline[] =>
  inside.map((one) => {
    if ('text' in one) return { ...one, text: unturned(one.text) };
    if ('raw' in one) return { ...one, raw: unturned(one.raw) };
    return 'inside' in one ? { ...one, inside: unturnedAll(one.inside) } : one;
  });

// A picture is only a link too: getting it would tell its server that the message is being read.
const link = (token: Tokens.Link | Tokens.Image, place: Place): readonly Inline[] => {
  const isLiteral = token.type === 'link' && token.autolink === true;
  const within = { ...place, depth: place.depth + 1, isInLink: true };
  const written: readonly Inline[] = isLiteral
    ? [{ kind: 'text', text: token.text }]
    : readInline(token.tokens, within);
  if (place.isInLink === true) return written;
  const inside = unturnedAll(written);
  const address = isLiteral ? token.href : decodeEntities(token.href);
  const href = safeLink(address);
  const label = textOf(inside);
  const isEmpty = label.trim() === '';
  const shown: readonly Inline[] = isEmpty ? [{ kind: 'text', text: unturned(address) }] : inside;
  if (href !== undefined) {
    return [
      { kind: 'link', href, leadsTo: leadsTo(isEmpty ? address : label, href), inside: shown },
    ];
  }
  // Where it would have led is said, as for a file in a repo.
  return isEmpty || label === address
    ? shown
    : [...inside, { kind: 'text', text: ` (${address})` }];
};

const read = (token: Token, place: Place): readonly Inline[] => {
  place.limits.draw(place.depth);
  if (isMathsToken(token)) {
    return [readMaths(token, place.limits) ?? { kind: 'text', text: token.raw }];
  }
  if (!isMarkedToken(token)) return [{ kind: 'text', text: token.raw }];
  const within = { ...place, depth: place.depth + 1 };
  switch (token.type) {
    case 'text':
      return token.tokens === undefined
        ? [{ kind: 'text', text: decodeEntities(token.text) }]
        : readInline(token.tokens, within);
    case 'escape':
      return [{ kind: 'text', text: token.text }];
    case 'codespan':
      return [{ kind: 'code', text: token.text }];
    case 'strong':
    case 'em':
    case 'del':
      return [{ kind: token.type, inside: readInline(token.tokens, within) }];
    case 'br':
      return [{ kind: 'break' }];
    case 'checkbox':
      return [{ kind: 'check', isDone: token.checked }];
    case 'link':
    case 'image':
      return link(token, place);
    // Shown as it was written. The others do not come inside a line.
    case 'html':
    case 'blockquote':
    case 'code':
    case 'def':
    case 'heading':
    case 'hr':
    case 'list':
    case 'list_item':
    case 'paragraph':
    case 'space':
    case 'table':
      return [{ kind: 'text', text: token.raw }];
    default:
      return token satisfies never;
  }
};

// What is inside a line.
export const readInline = (tokens: readonly Token[], place: Place): readonly Inline[] =>
  tokens.flatMap((token) => read(token, place));
