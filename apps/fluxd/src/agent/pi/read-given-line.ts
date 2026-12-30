import { parseJson } from '../parse-json.ts';
import { record } from '../record.ts';
import type { GivenLine } from './given-line.ts';

// Nothing for a line that is not whole.
export const readGivenLine = (text: string): readonly GivenLine[] => {
  const { line, id, hash, at, model, effort } = record(parseJson(text));
  const isRead = typeof hash === 'string' && typeof at === 'number';
  if (line === 'own' && typeof model === 'string' && typeof effort === 'string') {
    return [{ line, model, effort }];
  }
  if (line === 'other' && isRead) return [{ line, hash, at }];
  if (typeof id !== 'string') return [];
  if (line === 'read' && isRead) return [{ line, id, hash, at }];
  if (line === 'given' && typeof hash === 'string') return [{ line, id, hash }];
  return line === 'dropped' || line === 'done' ? [{ line, id }] : [];
};
