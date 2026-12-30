import type { ReactElement } from 'react';
import { useRef } from 'react';

import { useLetIn } from '../hooks/useLetIn.ts';
import type { MembersView } from '../hooks/useMembers.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { LetInStep } from './LetInStep.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'clock' | 'questions'>;
  view: MembersView;
}

const closeNames = {
  opening: 'Cancel',
  open: 'Cancel',
  asks: 'Cancel',
  joined: 'Done',
  ended: 'Close',
};

// Letting in a new device, from its link to its yes (3-security, 3.1). One at a time, and it
// ends when the page is left.
export const AddDevice = ({ parts, view }: Props): ReactElement => {
  const letIn = useLetIn(parts);
  const state = useWatched(letIn);
  const place = useRef<HTMLElement>(null);
  const canOpen = state.is === 'none' || state.is === 'ended';
  // Until the operator has said who was removed, no box is trusted with somebody new.
  const isReady = view.inReach !== undefined && !view.isDisputed;
  // After a yes it is too late.
  const canClose = state.is !== 'none' && !(state.is === 'asks' && state.isAnswered);
  return (
    <section ref={place} className="stack" tabIndex={-1} aria-label="Add a device">
      {state.is === 'none' ? null : (
        <LetInStep {...{ state, view }} ahead={parts.clock.ahead()} answer={letIn.answer} />
      )}
      <div className="acts">
        {canOpen ? (
          <button
            type="button"
            className="btn"
            disabled={!isReady}
            onClick={() => {
              void letIn.open();
            }}
          >
            {state.is === 'none' ? 'Add a device' : 'Make a new link'}
          </button>
        ) : null}
        {canClose ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              letIn.close();
              place.current?.focus();
            }}
          >
            {closeNames[state.is]}
          </button>
        ) : null}
      </div>
      {canOpen && !isReady ? (
        <p className="small muted">
          {view.isDisputed
            ? 'You can do this once you have answered who was removed.'
            : 'You can do this once a box has been reached.'}
        </p>
      ) : null}
    </section>
  );
};
