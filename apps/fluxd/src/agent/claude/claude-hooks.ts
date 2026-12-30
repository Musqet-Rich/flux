import type { AgentStart } from '../agent.ts';
import { record } from '../record.ts';
import { undocumented } from './undocumented.ts';

type Message = Readonly<Record<string, unknown>>;
type HookEvent = keyof typeof undocumented.hooks.answers;
// Gives the answer to what Claude tells of that moment, or nothing.
type Hook = (input: Message) => object | undefined | Promise<object | undefined>;

export interface ClaudeHooks {
  // For the first request: at which moments Claude is to ask.
  readonly events: readonly HookEvent[];
  // Takes a `control_request`. Gives back whether it was for a hook, and then it is answered.
  readonly asked: (message: Message) => boolean;
  // Takes a `control_cancel_request`.
  readonly dropped: (message: Message) => void;
}

export interface ClaudeHooksParts {
  readonly write: (message: object) => void;
  readonly log: (text: string) => void;
  readonly start: Pick<AgentStart, 'afterCompact' | 'atEnd'>;
  readonly withinMs?: number;
}

const { asked: askedIn, answers, most } = undocumented.hooks;

const hooksOf = ({
  afterCompact,
  atEnd,
}: ClaudeHooksParts['start']): Partial<Record<HookEvent, Hook>> => ({
  ...(afterCompact && {
    // It is asked at other beginnings too. What is due then goes with the first message.
    SessionStart: ({ source }) => {
      const words = source === 'compact' ? afterCompact(most) : undefined;
      return words === undefined || words.length > most ? undefined : answers.SessionStart(words);
    },
  }),
  ...(atEnd && {
    // `stop_hook_active` says nothing here: a hook of the person's own sets it as well.
    Stop: () => {
      const words = atEnd();
      return words === undefined ? undefined : answers.Stop(words);
    },
  }),
});

// What Claude asks fluxd at certain moments, over the stream it has with that process anyway. It does
// nothing until it has the answer, so it gets one whatever goes wrong here: an empty one, and it goes
// on as if there were no hook.
export const claudeHooks = (
  { write, log, start, withinMs = 5000 }: ClaudeHooksParts,
  hooks = hooksOf(start),
): ClaudeHooks => {
  const open = new Set<unknown>();
  // Only the first answer to a request counts.
  const respond = (request: unknown, response: object = {}): void => {
    if (!open.delete(request)) return;
    write({
      type: 'control_response',
      response: { subtype: 'success', request_id: request, response },
    });
  };
  const answer = async (
    request: unknown,
    hook: Hook | undefined,
    input: Message,
  ): Promise<void> => {
    const late = setTimeout(() => {
      log('a hook did not answer in time');
      respond(request);
    }, withinMs);
    try {
      // What is there at once is written at once, so that nothing which comes in between can take its place.
      const said = hook?.(input);
      respond(request, said instanceof Promise ? await said : said);
    } catch (error) {
      log(`a hook failed: ${String(error)}`);
      respond(request);
    } finally {
      clearTimeout(late);
    }
  };
  const byName = new Map<unknown, Hook>(Object.entries(hooks));
  return {
    events: (['SessionStart', 'Stop'] as const).filter((event) => byName.has(event)),
    asked: ({ request_id: request, request: wanted }) => {
      const asked = askedIn(record(wanted));
      if (!asked) return false;
      open.add(request);
      void answer(request, byName.get(asked.event), asked.input);
      return true;
    },
    dropped: ({ request_id: request }) => {
      respond(request);
    },
  };
};
