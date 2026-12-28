// The text of an entry about no session, such as a setting. Not a test itself.
import { made } from './hand-line.ts';

export const madeValue = (seq: number, kind: string, body: object): string =>
  JSON.stringify({
    ...JSON.parse(made({ seq, kind, body })),
    session: undefined,
    term: undefined,
  });
