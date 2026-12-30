import type { ReactElement } from 'react';
import { useState } from 'react';

import type { ShownPullRequest } from '../details/pull-requests.ts';
import { SafeLink } from './SafeLink.tsx';

const first = 5;

const One = ({ one }: { one: ShownPullRequest }): ReactElement => {
  const { name, href, title, about, isBad, age } = one;
  return (
    <li>
      {href === undefined ? <b>{name}</b> : <SafeLink href={href}>{name}</SafeLink>}{' '}
      <span dir="auto">{title}</span>
      <div className={isBad ? 'small bad' : 'small'}>{about}</div>
      {age === undefined ? null : <div className="small muted">{age}</div>}
    </li>
  );
};

// The pull requests of a session. Of many the first few, until the rest is asked for.
export const PullRequests = ({ all }: { all: readonly ShownPullRequest[] }): ReactElement => {
  const [isWhole, setIsWhole] = useState(false);
  return (
    <>
      <ul className="prs">
        {(isWhole ? all : all.slice(0, first)).map((one) => (
          <One key={one.id} one={one} />
        ))}
      </ul>
      {all.length > first ? (
        <button
          type="button"
          className="btn"
          aria-expanded={isWhole}
          onClick={() => {
            setIsWhole(!isWhole);
          }}
        >
          {isWhole ? 'Show fewer' : `Show all ${String(all.length)}`}
        </button>
      ) : null}
    </>
  );
};
