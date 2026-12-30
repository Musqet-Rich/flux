import type { ReactElement, ReactNode } from 'react';

import type { Fact } from '../details/session-facts.ts';

const shown = ({ value, isCode = false, go }: Fact): ReactNode => {
  if (go === undefined) return isCode ? <code>{value}</code> : value;
  return (
    <button type="button" className="go" onClick={go}>
      {value}
    </button>
  );
};

// Names and what they stand for. One that is not known has no line.
export const Facts = ({ of }: { of: readonly Fact[] }): ReactElement => (
  <dl className="kv">
    {of.map((fact) =>
      fact.value === undefined ? null : (
        <div key={fact.name}>
          <dt>{fact.name}</dt>
          <dd dir="auto">{shown(fact)}</dd>
        </div>
      ),
    )}
  </dl>
);
