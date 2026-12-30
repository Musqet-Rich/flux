import type { LatestTurn, SessionState } from '@flux/protocol';

import type { AgentEvent } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import { reportsRead } from './reports-read.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { toolTitle } from './tool-title.ts';
import { type AtEnd, type SaidOfTurn, turnReport } from './turn-report.ts';

type Told = Pick<SessionParts, 'live' | 'details'>;
type OfTool = Extract<AgentEvent, { kind: 'tool-started' | 'tool-ended' }>;

type Before = Pick<SessionState, 'run' | 'why'>;

const ofItsWork = new Set<unknown>(['question', 'failed', 'cut']);

// A turn that runs: what is shown of it live, and what its end will tell.
export class Turn {
  readonly id: string;
  readonly openedBy: LatestTurn['openedBy'];
  // Not known of one that another fluxd began.
  tools: number | undefined = 0;
  // By its full name, once it has answered.
  model: string | undefined;
  // The last finished piece of text.
  said = '';
  // Its context was compacted while it ran.
  hasCompacted = false;
  // After its end: what of the service or the account ended it, if the agent was not told to carry on, as it still held a message.
  endedBy: string | undefined;
  // How the session stood before it, if that is known.
  readonly #before: Before | undefined;
  // It says nothing itself of what the session comes to.
  #isOnlyClosing = false;
  #report: SaidOfTurn | undefined;
  // It was made before the agent read one more message, so it may not say all.
  #isOld = false;
  #wasAsked = false;
  // After its end: none was written, as the agent was to go on with a message that it had not read.
  #owesReport = true;
  // Nothing again once it has read one more message, as it works on then.
  #saidWhenAsked: string | undefined;
  // The reports that its agent has read by a tool. They count as given once it has finished.
  readonly reportsRead = new Set<string>();
  readonly #session: string;
  readonly #told: Told;
  // How much of the piece being written was shown.
  #shown = 0;
  readonly #running = new Map<string, { readonly name: string; readonly title: string }>();

  constructor(
    session: string,
    { id, openedBy }: Pick<LatestTurn, 'id' | 'openedBy'>,
    { live, details }: Told,
    before?: Before,
  ) {
    this.id = id;
    this.openedBy = openedBy;
    this.#session = session;
    this.#told = { live, details };
    this.#before = before && { run: before.run, why: before.why };
  }

  // Of one that another fluxd began, only what it wrote is known. `said`: the last of that.
  takeUp(said: string): void {
    this.said = said;
    this.tools = undefined;
  }

  // What the agent is asked as the turn is about to end, or nothing. Once in a turn, and not with a
  // message that it has not read: that one opens the next turn by itself, and it is asked there.
  atEnd(hasUnread: boolean): string | undefined {
    if (this.#wasAsked || hasUnread || (this.#report && !this.#isOld)) return undefined;
    this.#wasAsked = true;
    this.#saidWhenAsked = this.said;
    return this.#report ? turnReport.questionAgain : turnReport.question;
  }

  // A steer reaches the agent with the answer of a tool, and that can be the one it reports with.
  messageRead(): void {
    this.#isOld = this.#report !== undefined;
    this.#saidWhenAsked = undefined;
  }

  // Begun only to close it, for a message that was read in the one before. It tells what that one still
  // owes, and else nothing: a report is never written twice.
  closes(last: Turn | undefined): void {
    this.#isOnlyClosing = true;
    this.#owesReport = false;
    if (!last) return;
    // It got that message after the question, if it was asked, so its very last words count.
    this.said = last.said;
    this.endedBy = last.endedBy;
    this.#owesReport = last.#owesReport;
  }

  // The last one counts, and is written with the end. Gives back whether there was one.
  keepReport(report: SaidOfTurn): boolean {
    const hadOne = this.#report !== undefined;
    this.#report = report;
    this.#isOld = false;
    return hadOne;
  }

  // What the session comes to again when it ends, if the turn itself says nothing of that. After an order
  // that the program answered it still needs somebody for what the agent did before. What kept a turn
  // from starting is over, as this one did.
  leaves(isOwnOrder: boolean): Before | undefined {
    if (this.#isOnlyClosing) return this.#before;
    if (!isOwnOrder) return undefined;
    const isOpen = this.#before?.run === 'needs_you' && ofItsWork.has(this.#before.why);
    return isOpen ? this.#before : { run: 'finished', why: null };
  }

  reportAtEnd(end: AtEnd): SaidOfTurn | undefined {
    const report = this.#owesReport ? turnReport.atEnd(this.#soFar, end) : undefined;
    this.#owesReport &&=
      !report && end.goesOn && end.how === 'finished' && !end.isStopping && !end.isOwnOrder;
    return report;
  }

  // Whether it ended with a question. `report`: what was written of it.
  asks(report: SaidOfTurn | undefined): boolean {
    return turnReport.asks(this.#soFar, report);
  }

  stream(text: string): void {
    this.#told.live({
      topic: 'stream',
      data: { session: this.#session, turn: this.id, at: this.#shown, text },
    });
    this.#shown += text.length;
  }

  finishPiece(text: string): void {
    this.said = text;
    this.#shown = 0;
  }

  // What a subagent does counts and is kept, and is not shown: nothing would say whose it is.
  tool(event: OfTool): void {
    if (event.kind === 'tool-started') this.#started(event);
    else this.#ended(event);
  }

  // For the write that ends it as finished.
  reportsGiven(log: SessionLog): Draft[] {
    return reportsRead(log, this.id, this.reportsRead);
  }

  // Tools that were still running will never say how they ended.
  over(): void {
    for (const id of this.#running.keys()) this.#show(id, 'failed');
    this.#running.clear();
    this.#told.details.over(this.id);
  }

  get #soFar(): Parameters<typeof turnReport.atEnd>[0] {
    return {
      said: this.said,
      saidWhenAsked: this.#saidWhenAsked,
      report: this.#report,
      hasCompacted: this.hasCompacted,
    };
  }

  #started({ id, tool: name, input, within }: OfTool & { kind: 'tool-started' }): void {
    this.tools = (this.tools ?? 0) + 1;
    const title = toolTitle(name, input);
    this.#told.details.started({ session: this.#session, turn: this.id, id, name, title, input });
    if (within !== undefined) return;
    this.#running.set(id, { name, title });
    this.#show(id, 'running');
  }

  #ended({ id, failed }: OfTool & { kind: 'tool-ended' }): void {
    this.#show(id, failed ? 'failed' : 'done');
    this.#running.delete(id);
  }

  #show(id: string, state: 'running' | 'done' | 'failed'): void {
    const tool = this.#running.get(id);
    if (tool === undefined) return;
    this.#told.live({
      topic: 'tool',
      data: { session: this.#session, turn: this.id, id, ...tool, state },
    });
  }
}
