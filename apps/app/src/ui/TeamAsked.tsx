import type { ReactElement } from 'react';
import { useId } from 'react';

import { useSettledTap } from '../hooks/useSettledTap.ts';
import type { TeamAsked as Asked } from '../hooks/useTeamAsk.ts';
import { useTeamAsk } from '../hooks/useTeamAsk.ts';
import { useWindow } from '../hooks/useWindow.ts';
import type { AppParts } from '../page/app-parts.ts';

interface Props {
  parts: Pick<AppParts, 'places' | 'connection' | 'clock'>;
}

const words = { settle: 'Settle', delete: 'Delete' } as const;
const busy = { settle: 'Settling', delete: 'Deleting' } as const;

const wholeOf = (count: number): string => {
  if (count === 0) return '';
  return count === 1 ? ' with its Builder' : ` with its ${String(count)} Builders`;
};

const Becomes = ({ asked: { lead, builders } }: { asked: Asked }): ReactElement => (
  <ul className="becomes" aria-label="What happens to each">
    {[...builders, lead].map(({ session, title, becomes }) => (
      <li key={session}>
        <b dir="auto">{title}</b>
        {session === lead.session ? ' (the Lead)' : ''}: {becomes}
      </li>
    ))}
  </ul>
);

const Buttons = ({ asked, parts: { places } }: Props & { asked: Asked }): ReactElement => {
  const { ask, lead, builders } = asked;
  const isBusy = ask.isBusy === true;
  const { take, hears } = useSettledTap(
    [...builders, lead].map(({ session, title, becomes }) => session + title + becomes).join(),
  );
  const leave = builders.length === 0 ? 'Leave it open' : 'Leave them open';
  return (
    <div className="acts" {...hears}>
      <button type="button" className="btn" onClick={places.leaveTeam}>
        {isBusy ? 'Close this question' : leave}
      </button>
      <button
        type="button"
        className={`btn ${ask.how === 'delete' ? 'bad' : 'pri'}`}
        aria-disabled={isBusy}
        onClick={() => {
          take(() => {
            places.closeTeam(new Set(builders.map(({ session }) => session)));
          });
        }}
      >
        {isBusy ? busy[ask.how] : `${words[ask.how]}${wholeOf(builders.length)}`}
      </button>
    </div>
  );
};

const saidOf = ({ ask, isUp }: Asked): string | undefined =>
  ask.isBusy === true && !isUp ? 'This is sent as soon as a box can be reached.' : ask.said;

const Question = ({ asked, parts }: Props & { asked: Asked }): ReactElement => {
  const { ask, lead, builders } = asked;
  const element = useWindow('nav h2');
  const id = useId();
  return (
    <dialog
      ref={element}
      className="asked"
      aria-labelledby={id}
      onCancel={(event) => {
        // It is closed by what comes of it.
        event.preventDefault();
        parts.places.leaveTeam();
      }}
    >
      <h2 id={id} dir="auto">
        {words[ask.how]} “{lead.title}”{wholeOf(builders.length)}?
      </h2>
      <output className="bad" dir="auto">
        {saidOf(asked)}
      </output>
      <p>
        {builders.length === 0
          ? 'It has no open Builder any more.'
          : 'A Lead is not settled or deleted while a Builder of it is open.'}
      </p>
      <Becomes {...{ asked }} />
      {ask.how === 'delete' ? (
        <p>
          For 7 days you can bring them back, from “Recently deleted” at the end of your list. After
          that they are gone for good on all your boxes.
        </p>
      ) : null}
      <Buttons {...{ asked, parts }} />
    </dialog>
  );
};

// Asked once before a Lead is settled or deleted that has open Builders: with them, or not at all.
export const TeamAsked = ({ parts }: Props): ReactElement | null => {
  const asked = useTeamAsk(parts);
  return asked === undefined ? null : (
    <Question key={`${asked.ask.how} ${asked.lead.session}`} {...{ asked, parts }} />
  );
};
