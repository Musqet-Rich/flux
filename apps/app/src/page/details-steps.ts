import type { Navigation } from './navigation.ts';
import type { StepParts } from './settings-steps.ts';

const overChat = 'details over the chat';

// The ways in and out of the details of a session. Going back leads to its chat.
export const detailsSteps = ({
  now,
  history,
  push,
  replace,
  goBack,
}: StepParts): Pick<Navigation, 'openDetails' | 'closeDetails'> => ({
  openDetails: () => {
    const { session, isDetails } = now();
    if (session !== undefined && isDetails !== true)
      push(overChat, { isChat: true, isDetails: true });
  },
  closeDetails: () => {
    if (now().isDetails !== true) return;
    if (history.state === overChat) goBack(1);
    else replace(history.state, { isDetails: undefined });
  },
});
