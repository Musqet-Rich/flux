import { chainPrompt } from '../chain-floor/chain-prompt.ts';
import { roleCard } from '../chain-floor/role-card.ts';
import { chainGate } from '../chain-gate.ts';
import type { HandlerContext } from '../handler-context.ts';
import { manualFile } from '../help/manual-file.ts';
import { adoptedNote } from './adopted-note.ts';

// A running session placed under a live manager after it spawned (#226): its system prompt still
// says its reply is the status when it answers the operator (ADR 0049 § 5), which only holds for
// a session with no live parent. It is told at once, with a `self` write as the box (ADR 0042
// § 4), that the line no longer holds and what its new place asks of it: the tree's lines it would
// get if it spawned now (its role card, role-card.ts, then chain-prompt.ts). Its next spawn has
// them in its prompt. Called after a tree call and an unarchive, the only changes that can give a
// session a live parent (an archive only takes one away); it never throws into the change that
// called it.

type Ctx = Pick<HandlerContext, 'replyLapsed' | 'sessions' | 'chainGate'> &
  Partial<Pick<HandlerContext, 'supervisor' | 'env'>>;

type Supervisor = NonNullable<Ctx['supervisor']>;

const tell = async (ctx: Ctx, supervisor: Supervisor, session: string): Promise<void> => {
  try {
    const record = ctx.sessions.get(session);
    if (record.archived) return;
    // A live parent always gives the tree's lines; the filter only satisfies the type.
    const manual = ctx.env === undefined ? undefined : manualFile.path(ctx.env.dataDir);
    const card = roleCard(ctx.sessions, session, manual, chainGate.open(ctx));
    const lines = [card, chainPrompt(ctx.sessions, session)]
      .filter((part): part is string => part !== undefined)
      .join('\n\n');
    await supervisor(record).send(adoptedNote.text(lines));
  } catch (error) {
    console.error(`flux daemon: session ${session}: adoption note not sent: ${String(error)}`);
  }
};

export const tellAdopted = (ctx: Ctx): void => {
  const { supervisor } = ctx;
  if (supervisor === undefined) return;
  let lapsed: string[];
  try {
    lapsed = ctx.replyLapsed?.() ?? [];
  } catch (error) {
    console.error(`flux daemon: adoption notes not sent: ${String(error)}`);
    return;
  }
  for (const session of lapsed) void tell(ctx, supervisor, session);
};
