import type { ComponentProps, ReactElement } from 'react';

import { NewModel } from './NewModel.tsx';
import { NewMore } from './NewMore.tsx';

// What a new session runs on: the model, and behind More the agent itself and whom it reports to.
export const NewRuns = ({ model, ...rest }: ComponentProps<typeof NewModel>): ReactElement => (
  <>
    <NewModel {...{ model, ...rest }} />
    <NewMore agent={model.tool} team={model.team} {...rest} />
  </>
);
