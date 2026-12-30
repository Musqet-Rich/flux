import type { ReactElement } from 'react';

import { StepTitle } from './StepTitle.tsx';

// The member was removed somewhere else while the operator was asked about it.
export const GoneAlready = ({ leave }: { leave: () => void }): ReactElement => (
  <>
    <StepTitle text="It is not a member any more" />
    <p>It was removed meanwhile, here or somewhere else.</p>
    <div className="acts">
      <button type="button" className="btn" onClick={leave}>
        Back to the list
      </button>
    </div>
  </>
);
