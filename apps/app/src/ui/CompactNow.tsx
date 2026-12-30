import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import type { Asked } from '../details/context-now.ts';
import { contextNow } from '../details/context-now.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';

interface Props {
  parts: Pick<AppParts, 'actions'>;
  found: Pick<FoundSession, 'row'>;
  compacting: Asked;
}

const mostWords = 2000;

const Ask = ({ parts: { actions }, found: { row }, compacting }: Props): ReactElement => {
  const [typed, setTyped] = useState<string>();
  // Words that came to nothing are there again.
  const keep = typed ?? compacting.keep ?? '';
  const id = useId();
  const isEmpty = contextNow.isEmpty(row);
  const isOff = isEmpty || compacting.isAsked;
  const later = row.state?.doing === 'none' ? 'It is done at once.' : 'It is done after this turn.';
  return (
    <form
      className="keep"
      onSubmit={(event) => {
        event.preventDefault();
        if (isOff) return;
        const words = keep.trim();
        actions.compact(row.session, { wanted: true, ...(words !== '' && { keep: words }) });
        setTyped(undefined);
      }}
    >
      <label>
        <span className="small muted">What it must not forget, if anything</span>
        <input
          type="text"
          dir="auto"
          maxLength={mostWords}
          value={keep}
          onChange={({ target }) => {
            setTyped(target.value);
          }}
        />
      </label>
      <button type="submit" className="btn" aria-disabled={isOff} aria-describedby={id}>
        Compact now
      </button>
      <p id={id} className="small muted">
        {isEmpty
          ? 'There is nothing to compact yet.'
          : `The agent sums up what it knows, and goes on with that. ${later}`}
      </p>
    </form>
  );
};

// Has the context of a session compacted, or takes that back as long as it waits.
export const CompactNow = ({ parts, found, compacting }: Props): ReactElement => {
  const { session, state } = found.row;
  const waits = state?.afterTurn?.compact ?? undefined;
  const { text, isBad, isAsked } = compacting;
  return (
    <div data-row tabIndex={-1}>
      {state?.doing === 'compact' ? <p>It is being compacted. Stop is in the chat.</p> : null}
      {waits === undefined ? null : (
        <>
          <p dir="auto">
            It is compacted once this turn is over.
            {(waits.keep ?? '') === '' ? null : ` To keep: ${String(waits.keep)}`}
          </p>
          <button
            type="button"
            className="btn"
            aria-disabled={isAsked}
            onClick={() => {
              if (!isAsked) parts.actions.compact(session, { wanted: false });
            }}
          >
            Do not compact
          </button>
        </>
      )}
      {state?.doing === 'compact' || waits !== undefined ? null : (
        <Ask {...{ parts, found, compacting }} />
      )}
      <output className={isBad ? 'small bad' : 'small muted'}>{text}</output>
    </div>
  );
};
