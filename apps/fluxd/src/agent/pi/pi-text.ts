import { list } from '../list.ts';
import { record } from '../record.ts';

// The text of a message or of what a tool gave back: a list of pieces, or all of it as one.
export const piText = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : list(content)
        .map((piece) => {
          const { type, text } = record(piece);
          return type === 'text' && typeof text === 'string' ? text : '';
        })
        .join('');
