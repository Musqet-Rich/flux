import type { Navigation } from './navigation.ts';
import type { StepParts } from './settings-steps.ts';

const overChat = 'details over the chat';
const overDetails = 'a file over the details';
// The page was opened at those details, so there is nothing of ours before them.
const overLoneDetails = 'a file over lone details';

type Steps = Pick<Navigation, 'openDetails' | 'closeDetails' | 'openFile' | 'closeFile'>;

// The ways in and out of the details of a session, and of one file in them. Going back leads from
// the file to the rest, and from there to the chat.
export const detailsSteps = ({ now, history, push, replace, goBack }: StepParts): Steps => {
  const state = (): unknown => history.state;
  const steps: Steps = {
    openDetails: () => {
      const { session, isDetails } = now();
      if (session !== undefined && isDetails !== true)
        push(overChat, { isChat: true, isDetails: true });
    },
    closeDetails: () => {
      if (now().isDetails !== true) return;
      if (state() === overChat) goBack(1);
      else if (state() === overDetails) goBack(2);
      else replace(state(), { isDetails: undefined, isFile: undefined });
    },
    openFile: () => {
      const { isDetails, isFile } = now();
      if (isDetails !== true || isFile === true) return;
      push(state() === overChat ? overDetails : overLoneDetails, { isFile: true });
    },
    closeFile: () => {
      if (now().isFile !== true) return;
      if (state() === overDetails || state() === overLoneDetails) goBack(1);
      else replace(state(), { isFile: undefined });
    },
  };
  // Which file it was is not known any more after a reload.
  steps.closeFile();
  return steps;
};
