import type { ReactElement } from 'react';

import type { Brings } from '../chat/chat-item.ts';
import type { Names } from '../chat/name-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ReportCard } from './ReportCard.tsx';
import { SessionLink } from './SessionLink.tsx';

interface Props {
  brings: Brings;
  names: Names;
  parts: Pick<AppParts, 'navigation'>;
}

// The reports that a message brought, each with the session it is from.
export const BroughtReports = ({ brings, names, parts }: Props): ReactElement => (
  <>
    {brings.reports.map(({ id, session, report, isUpTo }) => (
      <ReportCard
        key={id}
        {...{ report, isUpTo }}
        of={
          <SessionLink
            {...{ parts, session }}
            title={names(session).title}
            instead="Another session"
          />
        }
      />
    ))}
  </>
);
