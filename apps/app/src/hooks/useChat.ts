import type { ChatItem } from '../chat/chat-items.ts';
import { chatItems } from '../chat/chat-items.ts';
import { openChoices } from '../chat/open-choices.ts';
import type { RunningTurn } from '../chat/running-turn.ts';
import { runningTurn } from '../chat/running-turn.ts';
import type { Outbox } from '../chat/outbox.ts';
import { outbox } from '../chat/outbox.ts';
import { viewText } from '../chat/view-text.ts';
import type { SessionView } from '../connection/live-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { FoundSession } from '../list/find-session.ts';
import { useKept } from './useKept.ts';
import { useWatched } from './useWatched.ts';

export interface ChatView {
  view: SessionView;
  // Said of how the messages were loaded.
  text: string | undefined;
  items: readonly ChatItem[];
  running: RunningTurn | undefined;
  out: Outbox;
  // Answers the agent offers. None once the operator has written something.
  choices: readonly string[];
}

const nothing: SessionView = { state: 'loading', entries: [], queue: [], older: false, tools: [] };

// The chat of the session that is open, as it is now.
export const useChat = (
  { chat, clock, connection }: Pick<AppParts, 'chat' | 'clock' | 'connection'>,
  { row }: FoundSession,
): ChatView => {
  const open = useWatched(chat);
  const commands = useWatched(connection.commands);
  const isUp = useWatched(connection).state === 'ready';
  const { session } = row;
  // The time of a command is over by our own clock.
  const now = useWatched(clock) - clock.ahead();
  const view = open?.session === session ? open.view : nothing;
  // The same list for as long as no entry comes, so that the history is not drawn again.
  const items = useKept(view.entries, chatItems);
  const offered = useKept(view.entries, openChoices);
  const out = outbox(commands, { session, isUp, now }, view);
  const hasAnswer = view.queue.length > 0 || out.sends.some(({ state }) => state === 'open');
  return {
    view,
    text: viewText(view),
    items,
    running: runningTurn(row, view),
    out,
    choices: hasAnswer ? [] : offered,
  };
};
