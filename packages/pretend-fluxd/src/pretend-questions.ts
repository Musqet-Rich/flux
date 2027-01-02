import type { Frame, FrameError } from '@flux/protocol';
import { requests } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import type { AnswersFrom } from './pretend-answers.ts';
import { pretendAnswers } from './pretend-answers.ts';
import { pretendChange } from './pretend-change.ts';
import { PretendCommands } from './pretend-commands.ts';
import type { PretendLine } from './pretend-line.ts';
import type { PretendLog } from './pretend-log.ts';
import type { PretendPresence } from './pretend-presence.ts';
import type { PretendRunner } from './pretend-runner.ts';
import type { PretendSessions } from './pretend-sessions.ts';

interface QuestionParts {
  log: PretendLog;
  sessions: PretendSessions;
  runner: PretendRunner;
  commands: PretendCommands;
  clock: Clock;
  presence: PretendPresence;
  partSize: number;
  isBehind: () => boolean;
  // Tells every app of new entries, and of the row of the session they are about.
  toAll: (entries: string[], session?: string) => void;
}

interface Asking {
  line: PretendLine;
  opened: Set<string>;
}

type Request = Extract<Frame, { type: 'req' }>;
type Answered = { parts: unknown[] } | { error: FrameError };

const no = (code: string, text: string): Answered => ({ error: { code, text } });

const unknown = no('unsupported', 'this box does not know that question');

// Answers what an app asks (2-messages-versions, 2.4).
export class PretendQuestions {
  readonly #parts: QuestionParts;

  constructor(parts: QuestionParts) {
    this.#parts = parts;
  }

  ask(app: Asking, request: Request): void {
    const { method, params, to } = request;
    const away = this.#away(to, method, params);
    const answer = (answered: Answered): void => {
      this.#answer(app, request, answered);
    };
    if (!away && this.#parts.commands.terminal.ask(method, params, answer)) return;
    answer(away ?? this.#read(method, params, to) ?? this.#write(app, method, params));
  }

  #answer(app: Asking, { id, method, params }: Request, answered: Answered): void {
    if ('error' in answered) {
      app.line.tell({ type: 'res', id, ok: false, error: answered.error });
      return;
    }
    const { parts } = answered;
    for (const [at, result] of parts.entries()) {
      const more = at < parts.length - 1 ? { more: true } : {};
      app.line.tell({ type: 'res', id, ok: true, result, ...more });
    }
    this.#answered(app, method, params);
  }

  // One that is not for this box is passed on, if the other can be reached.
  #away(to: string | undefined, method: string, params: unknown): Answered | undefined {
    const { sessions, presence } = this.#parts;
    if (to === undefined) return pretendAnswers.folders.away(sessions, method, params);
    const box = sessions.has(to) ? sessions.owner(to).box : to;
    if (!presence.has(box)) return no('not_found', 'nobody here knows that box or session');
    return presence.isAwake(box)
      ? undefined
      : no('away', 'that box is asleep or cannot be reached');
  }

  #read(method: string, params: unknown, to?: string): Answered | undefined {
    const { log, sessions, runner, commands, presence, partSize, isBehind } = this.#parts;
    const from: AnswersFrom = {
      log,
      sessions,
      boxes: presence.all(),
      partSize,
      isBehind: isBehind(),
    };
    if (!requests.has(method)) return unknown;
    if (!requests.isParams(method, params)) return no('bad_request', 'this makes no sense');
    if (method === 'sessions.list') return pretendAnswers.list(from);
    if (method === 'box.repos') return pretendAnswers.repos(to);
    // Nobody signs in or out of a made-up box.
    if (method === 'account.look') return { parts: [{ at: Date.now() }] };
    if (method === 'box.left') return pretendAnswers.left(to);
    if (method === 'values.list') return pretendAnswers.values(from);
    if (method === 'detail.get' && requests.isParams(method, params)) {
      return pretendAnswers.detail(commands.long, runner, params);
    }
    if (method === 'search' && requests.isParams(method, params)) {
      return pretendAnswers.search(from, params);
    }
    if (method === 'session.page' && requests.isParams(method, params)) {
      return pretendAnswers.page(from, params);
    }
    if (method === 'session.cost' && requests.isParams(method, params)) {
      return pretendAnswers.cost(from, params);
    }
    return pretendAnswers.folders.answer({ sessions, shared: runner.files.shared }, method, params);
  }

  #write({ line, opened }: Asking, method: string, params: unknown): Answered {
    const { log, sessions, runner, commands, clock, toAll } = this.#parts;
    if (method === 'session.leave' && requests.isParams(method, params)) {
      opened.delete(params.session);
      return { parts: [{}] };
    }
    if (method === 'command.send' && requests.isParams(method, params)) {
      if (PretendCommands.mayHoldAddress(params))
        return no('bad_request', 'a repo and a branch go by their names');
      const order = commands.long.shorten(params);
      if (!commands.takes(order)) return no('bad_request', 'this does not fit in the log');
      const result = commands.accept(order);
      // An app that was away when the result came has no other way to learn of it.
      if (result !== undefined) {
        line.tell({ type: 'live', topic: 'entries', data: { entries: [result] } });
      }
      return { parts: [{}] };
    }
    if (method === 'attachment.put' && requests.isParams(method, params)) {
      return runner.files.put(params);
    }
    if (method === 'value.set' && requests.isParams(method, params)) {
      const changed = pretendChange(log, sessions.team, params, clock.now());
      if ('error' in changed) return changed;
      if (changed.written !== undefined) {
        toAll([changed.written], params.session);
        if (params.kind === 'session.deleted') runner.deleted(params.session ?? '');
        if (params.kind === 'session.mark') runner.settled(params.session ?? '');
      }
      return { parts: [{ stamp: changed.stamp }] };
    }
    // What is left is for another full box to ask, not an app.
    return unknown;
  }

  // An app that opens a session in mid-turn is first sent what it has missed of it.
  #answered({ line, opened }: Asking, method: string, params: unknown): void {
    if (method !== 'session.page' || !requests.isParams(method, params) || params.before) return;
    opened.add(params.session);
    const { stream, tool } = this.#parts.runner.turn(params.session)?.sofar() ?? {};
    if (tool) line.tell({ type: 'live', topic: 'tool', data: tool });
    if (stream) line.tell({ type: 'live', topic: 'stream', data: stream });
  }
}
