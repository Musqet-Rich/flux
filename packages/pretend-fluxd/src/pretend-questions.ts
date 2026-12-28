import type { Frame, FrameError } from '@flux/protocol';
import { requests } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import type { AnswersFrom } from './pretend-answers.ts';
import { pretendAnswers } from './pretend-answers.ts';
import { pretendChange } from './pretend-change.ts';
import type { PretendCommands } from './pretend-commands.ts';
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
  // Tells every app of new entries.
  toAll: (entries: string[]) => void;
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

  ask(app: Asking, { id, method, params }: Request): void {
    const answered = this.#read(method, params) ?? this.#write(app, method, params);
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

  #read(method: string, params: unknown): Answered | undefined {
    const { log, sessions, presence, partSize, isBehind } = this.#parts;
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
    if (method === 'values.list') return pretendAnswers.values(from);
    if (method === 'detail.get') return no('not_found', 'the pretend box keeps no details');
    if (method === 'search' && requests.isParams(method, params)) {
      return pretendAnswers.search(from, params);
    }
    if (method === 'session.page' && requests.isParams(method, params)) {
      return pretendAnswers.page(from, params);
    }
    return undefined;
  }

  #write({ line }: Asking, method: string, params: unknown): Answered {
    const { log, commands, clock, toAll } = this.#parts;
    if (method === 'command.send' && requests.isParams(method, params)) {
      const result = commands.accept(params);
      // An app that was away when the result came has no other way to learn of it.
      if (result !== undefined) {
        line.tell({ type: 'live', topic: 'entries', data: { entries: [result] } });
      }
      return { parts: [{}] };
    }
    if (method === 'value.set' && requests.isParams(method, params)) {
      const changed = pretendChange(log, params, clock.now());
      if ('error' in changed) return changed;
      if (changed.written !== undefined) toAll([changed.written]);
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
