import type { ReactElement } from 'react';

import type { NewRepo as View } from '../hooks/useNewRepo.ts';
import type { NewSession } from '../new/new-session.ts';
import { OptField } from './OptField.tsx';
import { PathField } from './PathField.tsx';

interface Props {
  view: View;
  fresh: Pick<NewSession, 'repo' | 'branch'>;
  isStill: boolean;
  // The id of what is said about it.
  about: string;
}

// The repo that a new session works in, by the list of its box or by its address, and its branch.
export const NewRepo = ({ view, fresh, isStill, about }: Props): ReactElement | null => {
  const { isOffered, options, chosen, branch, isBranchWrong, repo } = view;
  const { choice } = chosen;
  if (!isOffered && choice.is === 'none') return null;
  return (
    <>
      <OptField
        {...{ about, options }}
        label="Repo"
        value={chosen.value}
        isOff={isStill}
        pick={(value) => {
          fresh.repo.set(options.find((one) => one.value === value)?.choice ?? choice);
          // It was one of the repo before.
          fresh.branch.set('');
        }}
      />
      {isOffered && choice.is === 'address' ? (
        <PathField
          {...{ isStill, about }}
          label="Address of the repo"
          hint="https://example.com/team/web"
          text={choice.text}
          isWrong={repo === undefined && choice.text.trim() !== ''}
          change={(text) => {
            fresh.repo.set({ is: 'address', text });
          }}
        />
      ) : null}
      {isOffered && choice.is !== 'none' ? (
        <PathField
          {...{ isStill, about }}
          label="Branch, if it matters"
          hint="The usual one"
          text={branch}
          isWrong={isBranchWrong}
          change={fresh.branch.set}
        />
      ) : null}
    </>
  );
};
