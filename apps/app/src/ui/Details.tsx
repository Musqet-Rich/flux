import type { ReactElement, RefObject } from 'react';

import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { DetailsBar } from './DetailsBar.tsx';
import { DetailsTabs } from './DetailsTabs.tsx';
import { ItemGuard } from './ItemGuard.tsx';
import { panelTabs } from './panel-tabs.ts';

export interface DetailsProps {
  parts: AppParts;
  found: FoundSession;
  released: () => void;
}

// What there is to know and to change of the session that is open: beside its chat, or over it.
export const Details = ({
  title,
  close,
  ...props
}: DetailsProps & {
  title: RefObject<HTMLHeadingElement | null>;
  close: () => void;
}): ReactElement => (
  <>
    <DetailsBar {...{ title, close }} parts={props.parts} name={props.found.row.title} />
    <ItemGuard
      of={props.found.row}
      instead={<p className="nothing">These details cannot be shown.</p>}
    >
      <DetailsTabs
        {...props}
        tabs={panelTabs}
        toTitle={() => {
          title.current?.focus();
        }}
      />
    </ItemGuard>
  </>
);
