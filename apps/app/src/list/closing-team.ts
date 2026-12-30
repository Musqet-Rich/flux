import type { SessionRow } from '@flux/protocol';

import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { Notice, NoticeBoard } from '../page/notice-board.ts';
import type { Closed, Closing } from './close-one.ts';
import type { CloseNeeds, Outcome } from './close-team.ts';
import { closeTeam } from './close-team.ts';
import { closedText } from './closed-text.ts';
import { openUnder } from './open-under.ts';
import { placeChange } from './place-change.ts';

// What the operator is asked before a Lead is closed that has open Builders.
export interface TeamAsk {
  how: Closing;
  lead: string;
  // What came of the last press, if it is asked again for the rest.
  said?: string | undefined;
  // The answer is on its way, which can take as long as no box can be reached.
  isBusy?: boolean;
  // Not in sight while that lasts, as the operator goes on with something else.
  isHidden?: boolean;
}

export interface ClosingTeam {
  asked: Watched<TeamAsk | null>;
  // Whether that has to be asked first, which it then is.
  askTeam: (how: Closing, lead: SessionRow) => boolean;
  // Closes the open Builders among these, and then the Lead if it has no other. `seen`: those that the
  // operator was told of.
  closeTeam: (seen: ReadonlySet<string>) => void;
  // Not at all, or not the rest. What is on its way goes on, and its end is told.
  leaveTeam: () => void;
}

interface Needs extends CloseNeeds {
  board: NoticeBoard;
}

// Tells what was closed, with one undo for all of it.
const telling =
  (needs: Needs) =>
  (how: Closing, all: readonly Closed[], isLater: boolean): void => {
    const { board } = needs;
    if (all.length === 0) return;
    const undo = async (): Promise<void> => {
      const failed = await closeTeam.undoAll(needs, all);
      board.show({ text: closedText.undone(how, failed), isRefusal: failed.length > 0 });
    };
    const notice: Notice = {
      text: closedText.closed(how, all, isLater),
      undo: () => {
        board.take(notice);
        void undo();
      },
    };
    board.show(notice);
  };

interface Pressed extends Outcome {
  isOver: boolean;
  isLater: boolean;
  isNew: boolean;
}

// One press: the Builders that the operator was told of, and then the Lead, if nothing keeps it.
const press = async (
  needs: Needs,
  { how, lead }: TeamAsk,
  seen: ReadonlySet<string>,
): Promise<Pressed> => {
  const { rows, boxNow } = needs;
  const isSeen = ({ session }: SessionRow): boolean => seen.has(session);
  const open = openUnder.under(rows(), lead).filter((row) => isSeen(row));
  // As it is then: it may have been at work since.
  const own = (): readonly SessionRow[] => rows().filter(({ session }) => session === lead);
  const isLater =
    how === 'settle' && [...open, ...own()].some((row) => placeChange.isAtWork(row, boxNow()));
  const hasNew = (): boolean => !openUnder.under(rows(), lead).every((row) => isSeen(row));
  const team = await closeTeam.closeAll(needs, how, open);
  if (team.failed.length > 0 || hasNew()) {
    return { ...team, isOver: false, isLater, isNew: hasNew() };
  }
  const last = await closeTeam.closeAll(needs, how, own());
  return {
    done: [...team.done, ...last.done],
    failed: last.failed,
    isOver: last.failed.length === 0,
    isLater,
    isNew: hasNew(),
  };
};

// A Lead is closed with its Builders or not at all: these first, and the Lead last, each as any session
// (6-director, 3.4). So if the page is closed in the middle, the Lead is still there for those that are
// open.
export const closingTeam = (needs: Needs): ClosingTeam => {
  const asked = watched<TeamAsk | null>(null);
  const tell = telling(needs);
  // Since it was first asked, for one undo.
  let done: readonly Closed[] = [];
  const whole = (): { closed: readonly Closed[]; back: readonly Closed[] } => ({
    closed: done.filter((one) => !closeTeam.isBack(needs.rows(), one)),
    back: done.filter((one) => closeTeam.isBack(needs.rows(), one)),
  });
  const end = (how: Closing, isLater: boolean): void => {
    asked.set(null);
    tell(how, whole().closed, isLater);
    done = [];
  };
  const run = async (ask: TeamAsk, seen: ReadonlySet<string>): Promise<void> => {
    const { how, lead } = ask;
    const { isOver, isLater, isNew, failed, done: now } = await press(needs, ask, seen);
    done = closeTeam.together(done, now);
    if (isOver) end(how, isLater);
    else asked.set({ how, lead, said: closedText.partly(how, { ...whole(), failed, isNew }) });
  };
  return {
    asked: { now: asked.now, watch: asked.watch },
    askTeam: (how, { session }) => {
      if (openUnder.under(needs.rows(), session).length === 0) return false;
      const now = asked.now();
      // One at a time: the one that is on its way comes back in sight.
      asked.set(now?.isBusy === true ? { ...now, isHidden: false } : { how, lead: session });
      return true;
    },
    closeTeam: (seen) => {
      const ask = asked.now();
      if (ask === null || ask.isBusy === true) return;
      asked.set({ ...ask, isBusy: true });
      void run(ask, seen);
    },
    leaveTeam: () => {
      const ask = asked.now();
      if (ask?.isBusy === true) asked.set({ ...ask, isHidden: true });
      else if (ask !== null) end(ask.how, false);
    },
  };
};
