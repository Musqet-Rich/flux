import type { ReactElement } from 'react';
import { useRef } from 'react';

import { useBoxUpdate } from '../hooks/useBoxUpdate.ts';
import type { MembersView } from '../hooks/useMembers.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { BoxRow } from '../page/member-rows.ts';
import { updateText } from '../update/update-text.ts';
import { AtTerminal } from './AtTerminal.tsx';
import { UpdateButtons } from './UpdateButtons.tsx';
import { WaitsFor } from './WaitsFor.tsx';

interface Props {
  parts: AppParts;
  view: MembersView;
  row: BoxRow;
  // Whether somebody looks at it.
  isOpen: boolean;
}

// Then there is nothing to ask of it here.
const noButtons: ReadonlySet<string | undefined> = new Set(['not_allowed', 'unsupported']);

const { checkedText, stateText, backText, adviceText, askedText, codeOf } = updateText;

// The version of a box, whether there is a newer one, and how the way to it goes. All of it is what the box
// says. Its sentences are shown as text, whatever is in them.
export const BoxUpdate = ({ parts, view, row, isOpen }: Props): ReactElement => {
  const { now, ask } = useBoxUpdate(parts, row, view, isOpen);
  const line = useWatched(parts.connection);
  const place = useRef<HTMLElement>(null);
  const { update } = now;
  const code = codeOf(now);
  // The box is back with another format, so what it said before is over. The top of the page says what to do.
  const isRefused = line.state === 'refused';
  const isForTerminal = line.state === 'refused' ? line.isBoxOlder : code === 'unsupported';
  return (
    <section ref={place} className="box-update" tabIndex={-1} aria-label={`Version of ${row.name}`}>
      <p>
        {row.version === undefined ? 'It has not said its version yet.' : `Version ${row.version}.`}{' '}
        <span className="muted">{checkedText(now)}</span>
      </p>
      <output>
        {(isRefused ? [] : [stateText(now), backText(now), askedText(now), adviceText(now)]).map(
          (text, at) =>
            // Each has its own place.
            // oxlint-disable-next-line react/no-array-index-key
            text === undefined ? null : <p key={at}>{text}</p>,
        )}
      </output>
      {update?.state === 'waiting' && !isRefused ? (
        <WaitsFor {...{ parts }} sessions={update.sessions ?? []} />
      ) : null}
      {isForTerminal ? <AtTerminal /> : null}
      {line.state !== 'ready' || noButtons.has(code) ? null : (
        <UpdateButtons
          {...{ now }}
          ask={(args) => {
            ask(args);
            // The button that was pressed may go with that.
            if (args.look !== true) place.current?.focus();
          }}
        />
      )}
    </section>
  );
};
