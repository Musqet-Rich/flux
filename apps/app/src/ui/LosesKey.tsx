import type { ReactElement, ReactNode } from 'react';

import { losesKeyWords } from '../pair/loses-key-words.ts';
import { Icon } from './Icon.tsx';

// In place of a pairing, in a browser that was seen to lose the key. `actions`: the way back for one
// that is paired already.
export const LosesKey = ({ actions }: { actions?: ReactNode }): ReactElement => {
  const { title, why, next } = losesKeyWords(navigator);
  return (
    <main className="first">
      <h1 className="ttl">Flux</h1>
      <div className="stop" role="alert">
        <Icon name="warning" />
        <h2 className="ttl">{title}</h2>
        <p>{why}</p>
        <p>{next}</p>
      </div>
      {actions}
    </main>
  );
};
