import type { Token, Tokens } from 'marked';

import { decodeEntities } from './decode-entities.ts';
import { isMarkedToken } from './is-marked-token.ts';
import type { Inline } from './markdown-tree.ts';
import type { ReadLimits } from './read-limits.ts';
import { namesOtherSite } from './names-other-site.ts';
import { safeLink } from './safe-link.ts';

interface Place {
  limits: ReadLimits;
  depth: number;
  // A link cannot be inside another.
  isInLink?: boolean;
}

const textOf = (inside: readonly Inline[]): string =>
  inside
    .map((one) => ('text' in one ? one.text : 'inside' in one ? textOf(one.inside) : ''))
    .join('');

// A picture is only a link too: getting it would tell its server that the message is being read.
const link = (token: Tokens.Link | Tokens.Image, place: Place): readonly Inline[] => {
  const isLiteral = token.type === 'link' && token.autolink === true;
  const within = { ...place, depth: place.depth + 1, isInLink: true };
  const inside: readonly Inline[] = isLiteral
    ? [{ kind: 'text', text: token.text }]
    : readInline(token.tokens, within);
  if (place.isInLink === true) return inside;
  const address = isLiteral ? token.href : decodeEntities(token.href);
  const href = safeLink(address);
  const label = textOf(inside);
  const shown: readonly Inline[] = label.trim() === '' ? [{ kind: 'text', text: address }] : inside;
  if (href !== undefined) {
    const made: Inline = { kind: 'link', href, inside: shown };
    // A phone does not show where a link leads, so a label must not say another place.
    return namesOtherSite(label, href) ? [made, { kind: 'text', text: ` (${href})` }] : [made];
  }
  // Where it would have led is said, as for a file in a repo.
  return label.trim() === '' || label === address
    ? shown
    : [...inside, { kind: 'text', text: ` (${address})` }];
};

const read = (token: Token, place: Place): readonly Inline[] => {
  place.limits.draw(place.depth);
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
