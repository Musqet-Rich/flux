import type { ReactElement } from 'react';

// Sentences below something to choose, each on a line of its own.
export const Notes = ({ of }: { of: readonly (string | undefined)[] }): ReactElement => (
  <>{of.map((text) => (text === undefined ? null : <p key={text}>{text}</p>))}</>
);
