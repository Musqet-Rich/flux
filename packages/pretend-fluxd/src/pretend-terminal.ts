import type { FrameError, Requests, TerminalEnd } from '@flux/protocol';
import { requests } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import { madeUpCommand } from './made-up-command.ts';
import type { PretendSessions } from './pretend-sessions.ts';

type Answered = { parts: unknown[] } | { error: FrameError };
type Answer = (answered: Answered) => void;

interface Reader {
  readonly from: number;
  readonly answer: Answer;
  readonly callOff: () => void;
}

interface Run {
  readonly id: string;
  readonly place: string;
  readonly readers: Set<Reader>;
  text: string;
  end?: TerminalEnd;
  // Calls off what it would say next.
  callOff: () => void;
}

// As long as a real box lets an answer wait.
const longestWait = 10_000;
const folder = '~/work/shop';

const no = (code: string, text: string): Answered => ({ error: { code, text } });
const fine: Answered = { parts: [{}] };
const unknown = no('not_found', 'this box does not know that command any more');

// The terminal of a pretend box. It runs nothing, and says what is made up for a few commands. The
// one app there is keeps what it asked for, over all its lines.
export class PretendTerminal {
  readonly #clock: Clock;
  readonly #sessions: PretendSessions;
  readonly #runs = new Map<string, Run>();

  constructor({ clock, sessions }: { clock: Clock; sessions: PretendSessions }) {
    this.#clock = clock;
    this.#sessions = sessions;
  }

  // Whether this is a question for the terminal. It is answered now or later.
  ask(method: string, params: unknown, answer: Answer): boolean {
    if (method === 'terminal.where' && requests.isParams(method, params)) {
      answer(this.#lacks(params.session) ?? { parts: [{ folder }] });
    } else if (method === 'terminal.run' && requests.isParams(method, params)) {
      answer(this.#run(params));
    } else if (method === 'terminal.read' && requests.isParams(method, params)) {
      this.#read(params, answer);
    } else if (method === 'terminal.stop' && requests.isParams(method, params)) {
      answer(this.#stop(params.id));
    } else return false;
    return true;
  }

  #lacks(session: string | undefined): Answered | undefined {
    return session === undefined || this.#sessions.has(session)
      ? undefined
      : no('not_found', 'that session is not on this box');
  }

  #run({ id, session, command }: Requests['terminal.run']['params']): Answered {
    if (this.#runs.has(id)) return fine;
    const place = session ?? '';
    if ([...this.#runs.values()].some((one) => one.place === place && !one.end)) {
      return no('busy', 'the command before this one still runs');
    }
    const lacks = this.#lacks(session);
    if (lacks) return lacks;
    const run: Run = { id, place, readers: new Set(), text: '', callOff: () => {} };
    this.#runs.set(id, run);
    const { pieces, pace = 0, code = 0 } = madeUpCommand(command, folder, this.#clock.now());
    this.#say(run, [...pieces], pace, code);
    return fine;
  }

  #say(run: Run, pieces: string[], pace: number, code: number): void {
    const piece = pieces.shift();
    if (piece === undefined) {
      this.#over(run, { code, signal: null });
      return;
    }
    run.text += piece;
    this.#tell(run);
    run.callOff = this.#clock.after(pace, () => {
      this.#say(run, pieces, pace, code);
    });
  }

  #read({ id, from }: Requests['terminal.read']['params'], answer: Answer): void {
    const run = this.#runs.get(id);
    if (run === undefined) {
      answer(unknown);
      return;
    }
    const callOff = this.#clock.after(longestWait, () => {
      run.readers.delete(reader);
      answer({ parts: [{ text: '' }] });
    });
    const reader: Reader = { from, answer, callOff };
    run.readers.add(reader);
    this.#tell(run);
  }

  #stop(id: string): Answered {
    const run = this.#runs.get(id);
    if (run === undefined) return unknown;
    run.callOff();
    this.#over(run, { code: null, signal: 'SIGINT', why: 'stopped' });
    return fine;
  }

  #over(run: Run, end: TerminalEnd): void {
    run.end ??= end;
    this.#tell(run);
  }

  #tell({ readers, text, end }: Run): void {
    for (const reader of readers) {
      if (!end && text.length <= reader.from) continue;
      readers.delete(reader);
      reader.callOff();
      reader.answer({ parts: [{ text: text.slice(reader.from), ...(end && { end }) }] });
    }
  }
}
