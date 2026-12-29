import type { FoundSignIn, SessionRow, SignInAnswer } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useId } from 'react';

import type { FoundText } from '../chat/found-text.ts';
import { foundText } from '../chat/found-text.ts';
import { useSettledTap } from '../hooks/useSettledTap.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { valuesNow } from '../page/values-now.ts';
import { AnswerState } from './AnswerState.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'answers'>;
  row: Pick<SessionRow, 'owner'>;
  all: readonly FoundSignIn[];
  // Which question this is.
  asked: string;
}

interface OneProps extends Pick<Props, 'parts' | 'asked'> {
  one: FoundText;
  answer: (value: SignInAnswer) => void;
}

const Found = ({ parts: { answers, connection }, one, asked, answer }: OneProps): ReactElement => {
  const title = useId();
  const pays = useId();
  const state = useWatched(answers.standing).get(one.setting);
  const isUp = useWatched(connection).state === 'ready';
  const choices = [
    { label: 'Use it', value: one.use },
    { label: "Don't use it", value: one.leave },
  ];
  return (
    <li>
      <p id={title} dir="auto">
        <b>{one.title}</b>
      </p>
      {one.where.map((line) => (
        <p key={line} dir="auto">
          {line}
        </p>
      ))}
      <p id={pays} className={one.costs ? 'costs' : undefined}>
        {one.pays}
      </p>
      {one.reach.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <div className="acts">
        {choices.map(({ label, value }) =>
          value === undefined ? null : (
            <button
              key={label}
              type="button"
              className="btn"
              aria-describedby={`${title} ${pays}`}
              aria-disabled={state?.is === 'sent'}
              onClick={() => {
                answer(value);
              }}
            >
              {label}
            </button>
          ),
        )}
      </div>
      <AnswerState {...{ state, isUp, asked }} />
    </li>
  );
};

// What Claude would use though nobody picked it, and the operator's yes or no to each.
export const FoundSignIns = ({ parts, row: { owner }, all, asked }: Props): ReactElement => {
  const { values } = useWatched(parts.connection.values);
  const box = valuesNow.boxName(values, owner) ?? 'its box';
  const texts = all.map((one) => foundText(one, values, owner, box));
  const { take, hears } = useSettledTap(JSON.stringify([all, texts.map(({ seen }) => seen)]));
  const paying = texts.filter(({ costs }) => costs);
  return (
    <div {...hears}>
      {paying.length > 1 ? <p>At most one of these can pay, so say yes to one only.</p> : null}
      <ul className="found" aria-label="What was found">
        {texts.map((one) => (
          <Found
            key={one.setting}
            {...{ parts, one, asked }}
            answer={(value) => {
              take(() => {
                parts.answers.give(one.setting, value, { seen: one.seen, asked });
              });
            }}
          />
        ))}
      </ul>
      <p>If you say no, Claude Code starts without it, on the account of this box.</p>
    </div>
  );
};
