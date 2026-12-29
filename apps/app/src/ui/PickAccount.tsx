import type { SessionRow } from '@flux/protocol';
import { settings } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useId } from 'react';

import { useSettledTap } from '../hooks/useSettledTap.ts';
import { useWatched } from '../hooks/useWatched.ts';
import { accountPays } from '../new/account-pays.ts';
import type { BoxAccount } from '../new/box-accounts.ts';
import type { AppParts } from '../page/app-parts.ts';
import { AnswerState } from './AnswerState.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'answers'>;
  row: Pick<SessionRow, 'owner'>;
  all: readonly BoxAccount[];
  // Which question this is.
  asked: string;
}

// The accounts that the operator can pick for a box, each by its name and with who pays before the
// button. None is chosen beforehand.
export const PickAccount = ({ parts, row, all, asked }: Props): ReactElement => {
  const pays = useId();
  const { answers, connection } = parts;
  const { values } = useWatched(connection.values);
  const isUp = useWatched(connection).state === 'ready';
  const setting = settings.writeName({ sort: 'current', box: row.owner });
  const state = useWatched(answers.standing).get(setting);
  const seen = values.find((one) => one.kind === 'setting' && one.body.name === setting)?.stamp;
  const { take, hears } = useSettledTap(
    JSON.stringify(all.map(({ id, name, type }) => [id, name, type])),
  );
  return (
    <div {...hears}>
      <p>The one you pick is then the account of every session on this box.</p>
      <ul className="found" aria-label="Accounts to pick from">
        {all.map(({ id, name, type }, at) => (
          <li key={id}>
            <p dir="auto">
              <b>{name}</b>
            </p>
            <p
              id={`${pays}${String(at)}`}
              className={type === 'subscription' ? undefined : 'costs'}
            >
              {accountPays(type)}
            </p>
            <button
              type="button"
              className="btn"
              aria-describedby={`${pays}${String(at)}`}
              aria-disabled={state?.is === 'sent'}
              onClick={() => {
                take(() => {
                  answers.give(setting, id, { seen: seen ?? null, asked });
                });
              }}
            >
              Use {name}
            </button>
          </li>
        ))}
      </ul>
      <AnswerState {...{ state, isUp, asked }} />
    </div>
  );
};
