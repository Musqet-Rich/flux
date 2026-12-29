import type { MarkedToken, Token } from 'marked';

const types: ReadonlySet<string> = new Set<MarkedToken['type']>([
  'blockquote',
  'br',
  'checkbox',
  'code',
  'codespan',
  'def',
  'del',
  'em',
  'escape',
  'heading',
  'hr',
  'html',
  'image',
  'link',
  'list',
  'list_item',
  'paragraph',
  'space',
  'strong',
  'table',
  'text',
]);

// `marked` leaves room for tokens of extensions, and we have none.
export const isMarkedToken = (token: Token): token is MarkedToken => types.has(token.type);
