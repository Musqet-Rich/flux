import type { ReactElement } from 'react';

import type { Fact } from '../details/session-facts.ts';

// Names and what they stand for. One that is not known has no line.
export const Facts = ({ of }: { of: readonly Fact[] }): ReactElement => (
  <dl className="kv">
    {of.map(({ name, value, isCode = false }) =>
      value === undefined ? null : (
        <div key={name}>
          <dt>{name}</dt>
          <dd dir="auto">{isCode ? <code>{value}</code> : value}</dd>
        </div>
      ),
    )}
  </dl>
);
