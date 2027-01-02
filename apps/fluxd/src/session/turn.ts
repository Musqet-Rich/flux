import { fluxItem } from '@flux/protocol';
import type { LatestTurn, QueueItem, SessionState, TurnHow } from '@flux/protocol';

import type { AgentEvent, AgentHistory, TurnEnded } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import type { ToldInTurn } from './flux-tool.ts';
import { reportsRead } from './reports-read.ts';
import type { Away, SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { toolTitle } from './tool-title.ts';
import type { GivenMessage } from './turn-entries.ts';
import { type AtEnd, type SaidOfTurn, turnReport } from './turn-report.ts';

type Tells = Pick<SessionParts, 'live' | 'details'>;
type OfTool = Extract<AgentEvent, { kind: 'tool-started' | 'tool-ended' }>;

type Before = Pick<SessionState, 'run' | 'why'>;

const ofItsWork = new Set<unknown>(['question', 'failed', 'cut']);

export interface Left {
  // Nothing if none ran.
  readonly turn: Pick<LatestTurn, 'id' | 'openedBy'> | undefined;
  // The last it wrote.
  readonly said: string;
  readonly given: readonly GivenMessage[];
}

export interface Cutting {
  // For the person.
  readonly text?: string;
  readonly history: AgentHistory | undefined;
  // What waited when it went wrong.
  readonly waited: readonly QueueItem[];
  // Nothing needs to wait for the person.
  readonly goOn: boolean;
  // The box was away, and the person is asked first.
  readonly away?: Away | undefined;
}

interface SortedOut {
  readonly read: readonly GivenMessage[];
  // They may have been read, so they are not given again.
  readonly unsure: readonly GivenMessage[];
  readonly unread: readonly GivenMessage[];
}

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
  // The agent opened it for the warning of an update. `idle`: it has used no tool since, and `at work`: it has,
  // and so went on with its work. `as any`: it has read something else as well, or had failed before.
  #forWarning: 'idle' | 'at work' | 'as any' | undefined;
  // After its end: none was written, as the agent was to go on with a message that it had not read.
  #owesReport = true;
  // Nothing again once it has read one more message, as it works on then.
  #saidWhenAsked: string | undefined;
  readonly told: ToldInTurn = { reports: new Set(), orders: new Set() };
  readonly #session: string;
  readonly #tells: Tells;
  // How much of the piece being written was shown.
  #shown = 0;
  readonly #running = new Map<string, { readonly name: string; readonly title: string }>();

  constructor(
    session: string,
    { id, openedBy }: Pick<LatestTurn, 'id' | 'openedBy'>,
    { live, details }: Tells,
    before?: Before,
  ) {
    this.id = id;
    this.openedBy = openedBy;
    this.#session = session;
    this.#tells = { live, details };
    this.#before = before && { run: before.run, why: before.why };
  }

  // Of one that another fluxd began, only what it wrote is known. `said`: the last of that.
  takeUp(said: string): void {
    this.said = said;
    this.tools = undefined;
  }

  // Whether a tool of the agent itself runs, and not only one of a subagent.
  get isInTool(): boolean {
    return this.#running.size > 0;
  }

  isForWarning(): void {
    this.#forWarning = 'idle';
  }

  // It uses a tool. Of a turn that failed nothing else is told after this one, so this one has to tell what
  // came of the work. One that was lost to the service is followed by a "carry on", which does that.
  isAtWork(): void {
    this.#forWarning = this.#before?.why === 'failed' ? 'as any' : 'at work';
  }

  // It was given something else as well.
  isAsked(): void {
    if (this.#forWarning) this.#forWarning = 'as any';
  }

  // And nothing is asked of it.
  get isOnlyForWarning(): boolean {
    return this.#forWarning === 'idle' || this.#forWarning === 'at work';
  }

  // Nothing came of it so far, so the session stands as it did before.
  get isAside(): boolean {
    return this.#forWarning === 'idle';
  }

  // Whether the session stands as before once it ends so. If it finished, the agent would have said by itself
  // what somebody has to know.
  endsAside(how: TurnHow): boolean {
    if (how !== 'finished') return how !== 'stopped' && this.isAside;
    return this.isOnlyForWarning && !this.#report && !turnReport.asks(this.#soFar);
  }

  // The same, as what the log says. `goesOn`: something waits. If that was for the service, it has answered.
  leavesAside(how: TurnHow, goesOn: boolean): Before | undefined {
    const isBack = how === 'finished' && goesOn && this.#before?.why === 'service';
    return isBack ? { run: 'finished', why: null } : this.#before;
  }

  // What the agent is asked as the turn is about to end, or nothing. Once in a turn, and not with a
  // message that it has not read: that one opens the next turn by itself, and it is asked there.
  atEnd(hasUnread: boolean): string | undefined {
    if (this.isOnlyForWarning) return undefined;
    if (this.#wasAsked || hasUnread || (this.#report && !this.#isOld)) return undefined;
    this.#wasAsked = true;
    this.#saidWhenAsked = this.said;
    return this.#report ? turnReport.questionAgain : turnReport.question;
  }

  // A steer reaches the agent with the answer of a tool, and that can be the one it reports with.
  messageRead(): void {
    this.isAsked();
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

  // What became of the messages an agent had when it went.
  sortOut(given: readonly GivenMessage[], history: AgentHistory | undefined): SortedOut {
    // Without a history to say so, whatever it said or did speaks against "unread".
    const didSomething = this.said !== '' || (this.tools ?? 0) > 0;
    const placeOf = ({ item, sent, saidRead }: GivenMessage): keyof SortedOut => {
      if (history?.read.has(item.id) === true) return 'read';
      // Nobody has to say what is to come of a warning of an update, and it is never given again. Pi writes one
      // that it did not read into its history as it ends, so there it counts as read, and stands in front of
      // the "carry on". That is accepted, as the "carry on" says that the update is over. If the agent said that
      // it read it, or opened this turn for it, no history has to say so: what it did since is lost otherwise.
      if (fluxItem.isOfUpdate(item)) {
        return saidRead || this.#forWarning ? 'read' : 'unread';
      }
      if (!sent) return 'unread';
      return (history?.doubtful ?? (saidRead || didSomething)) ? 'unsure' : 'unread';
    };
    const { read = [], unsure = [], unread = [] } = Object.groupBy(given, placeOf);
    return { read, unsure, unread };
  }

  // What came of it once it was cut. `nothing`: not even its message was read. `unsure`: a message may have
  // been read or not, and only the person can say what is to come of it.
  cameOf(
    given: readonly GivenMessage[],
    history: AgentHistory | undefined,
  ): 'nothing' | 'unsure' | 'some' {
    const { unread, unsure } = this.sortOut(given, history);
    if (unsure.length > 0) return 'unsure';
    const isUntouched = unread.length > 0 && unread.length === given.length;
    return this.openedBy !== 'agent' && isUntouched ? 'nothing' : 'some';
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
  leaves({ how, isOwnOrder }: Pick<TurnEnded, 'how' | 'isOwnOrder'>): Before | undefined {
    if (this.#isOnlyClosing) return this.#before;
    if (isOwnOrder !== true || how !== 'finished') return undefined;
    const isOpen = this.#before?.run === 'needs_you' && ofItsWork.has(this.#before.why);
    return isOpen ? this.#before : { run: 'finished', why: null };
  }

  reportAtEnd(end: AtEnd): SaidOfTurn | undefined {
    // Nobody asked it for anything in it. What it asks by itself has to reach somebody.
    if (this.isOnlyForWarning && !this.#report && !turnReport.asks(this.#soFar)) return undefined;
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
    this.#tells.live({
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
  toldOf(log: SessionLog): Draft[] {
    return reportsRead(log, this.id, this.told);
  }

  // Tools that were still running will never say how they ended.
  over(): void {
    for (const id of this.#running.keys()) this.#show(id, 'failed');
    this.#running.clear();
    this.#tells.details.over(this.id);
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
    this.#tells.details.started({ session: this.#session, turn: this.id, id, name, title, input });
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
    this.#tells.live({
      topic: 'tool',
      data: { session: this.#session, turn: this.id, id, ...tool, state },
    });
  }
}
