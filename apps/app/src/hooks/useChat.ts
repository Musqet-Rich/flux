import { openChoices } from '../chat/open-choices.ts';
import type { RunningTurn } from '../chat/running-turn.ts';
import { runningTurn } from '../chat/running-turn.ts';
import type { Outbox } from '../chat/outbox.ts';
import { outbox } from '../chat/outbox.ts';
import { viewText } from '../chat/view-text.ts';
import type { SessionView } from '../connection/live-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { ChatItems } from './useChatItems.ts';
import { useChatItems } from './useChatItems.ts';
import { useKept } from './useKept.ts';
import { useWatched } from './useWatched.ts';

export interface ChatView extends ChatItems {
  view: SessionView;
  // Said of how the messages were loaded.
  text: string | undefined;
  running: RunningTurn | undefined;
  out: Outbox;
  // The ids of messages that could not be withdrawn in time.
  late: ReadonlySet<string>;
  // Answers the agent offers. None once the operator has written something, and none while what is
  // here may lack the newest: an answer may be there already.
  choices: readonly string[];
}

const nothing: SessionView = {
  state: 'loading',
  entries: [],
  queue: [],
  beside: [],
  older: false,
  tools: [],
};

// The chat of the session that is open, as it is now.
export const useChat = (
  {
    chat,
    clock,
    connection,
    deliveries,
    drafts,
  }: Pick<AppParts, 'chat' | 'clock' | 'connection' | 'deliveries' | 'drafts'>,
  { row }: FoundSession,
): ChatView => {
  const open = useWatched(chat);
  const commands = useWatched(connection.commands);
  const delivered = useWatched(deliveries);
  const isUp = useWatched(connection).state === 'ready';
  const { session } = row;
  // The time of a command is over by our own clock.
  const now = useWatched(clock) - clock.ahead();
  const view = open?.session === session ? open.view : nothing;
  const shown = useChatItems({ connection }, view, useWatched(drafts.replyOf(session)));
  const offered = useKept(view.entries, openChoices);
  const out = outbox(commands, { session, isUp, now }, delivered);
  const waits = view.queue.some(({ onlyToKnow }) => onlyToKnow !== true);
  const hasAnswer = waits || out.sends.some(({ state }) => state === 'open');
  return {
    view,
    text: viewText(view),
    ...shown,
    running: runningTurn(row, view),
    out,
    late: delivered.late,
    choices: hasAnswer || view.state !== 'ready' ? [] : offered,
  };
};
