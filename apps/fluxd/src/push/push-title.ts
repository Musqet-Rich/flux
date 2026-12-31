import { cutText } from '../cut-text.ts';

// The longest that a phone shows, and little enough for one message in any language.
const mostTitle = 120;

export const pushTitle = (title: string): string =>
  cutText(title.replaceAll(/[\p{Cc}\s]+/gu, ' ').trim(), mostTitle) || 'A session';
