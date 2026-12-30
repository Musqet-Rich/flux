import type { ReactElement } from 'react';

import type { Doer } from '../chat/chat-item.ts';
import type { Names } from '../chat/name-text.ts';
import { nameText } from '../chat/name-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { SessionLink } from './SessionLink.tsx';

interface Props {
  from: Doer | 'flux';
  names: Names;
  parts: Pick<AppParts, 'navigation'>;
}

// Who sent a message. Only of the operator's own nothing is seen: these look like no others.
export const SenderLine = ({ from, names, parts }: Props): ReactElement => {
  if (from === 'operator') return <span className="unseen">You:</span>;
  if (from === 'flux') return <p className="small muted">From Flux:</p>;
  const { session } = from;
  const name = names(session);
  const role = nameText.roleText(name);
  return (
    <p className="small muted">
      From {name.title === undefined ? null : `${role} `}
      <SessionLink {...{ parts, session }} title={name.title} instead={role} />:
    </p>
  );
};
