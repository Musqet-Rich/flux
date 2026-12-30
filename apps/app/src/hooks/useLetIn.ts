import { useEffect, useState } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import { keepLetIn } from '../page/keep-let-in.ts';
import { LetIn } from '../page/let-in.ts';

// Lets in a new member, for as long as what shows it is there. After that the link is worth nothing.
export const useLetIn = ({
  connection,
  questions,
}: Pick<AppParts, 'connection' | 'questions'>): LetIn => {
  const [letIn] = useState(() => new LetIn(connection));
  useEffect(() => letIn.close, [letIn]);
  useEffect(
    () =>
      letIn.watch(() => {
        const state = letIn.now();
        if (state.is === 'joined' && state.isMeant && questions) keepLetIn(questions, state.member);
      }),
    [letIn, questions],
  );
  return letIn;
};
