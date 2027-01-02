import type { Frame, Method, Requests } from '@flux/protocol';
import { limits, requests } from '@flux/protocol';

import { AskError } from './ask-error.ts';
import { mergeParts } from './merge-parts.ts';

type Send = (frame: Frame) => void;

export interface Question<M extends Method> {
  method: M;
  params: Requests[M]['params'];
  // A box or a session, if the question is not for the box connected to.
  to?: string | undefined;
  // For what must not get lost, commands and changed values: silence means ask again, not give up.
  insist?: boolean | undefined;
  // For what belongs to one line: it fails with `away` once that ends, or if there is none.
  once?: boolean | undefined;
  // A feature without which a box would make something else of it. A later line to a box that lacks it does
  // not get it: it fails with `no_answer`, as the first one may have done it.
  needs?: string | undefined;
  // Each time it goes out, the first time too.
  sent?: (() => void) | undefined;
  // `leftOut`: the rows of a list that made no sense, and are not in it.
  answered: (result: Requests[M]['result'], leftOut: readonly unknown[]) => void;
  failed: (error: AskError) => void;
}

interface Open {
  frame: Frame;
  insist: boolean;
  once: boolean;
  needs: string | undefined;
  // One of `onlyOnce`.
  isCommand: boolean;
  sent: (() => void) | undefined;
  parts: unknown[];
  patience: number;
  timer?: ReturnType<typeof setTimeout> | undefined;
  finish: (parts: unknown[]) => void;
  fail: (error: AskError) => void;
}

// A box drops what is larger, so it would be asked for ever.
const isTooBig = (frame: Frame): boolean =>
  new TextEncoder().encode(JSON.stringify(frame)).length > limits.message;

const closed = (): AskError => AskError.own('closed', 'the connection was closed');
const away = (): AskError => AskError.own('away', 'there is no line to a box');

// What must never be done twice. Once it may have gone out, only the operator can say "again".
const onlyOnce: ReadonlySet<Method> = new Set<Method>(['terminal.run']);

// What a box may be silent about for longer. It looks who is signed in twice a minute at most, and a look
// can take half a minute.
const slow: ReadonlyMap<Method, number> = new Map<Method, number>([['account.look', 75_000]]);

// Every question that has no answer yet.
export class Asker {
  readonly #open = new Map<string, Open>();
  readonly #patience: number;
  #send: Send | undefined;
  #isClosed = false;

  // `patience`: how long a box may be silent about a question before it counts as unanswered. Each
  // part of a long answer starts it anew, so a slow link finishes. It does not run while there is
  // no line.
  constructor(patience: number) {
    this.#patience = patience;
  }

  // Gives back how to stop asking. Then neither `answered` nor `failed` is called.
  ask<M extends Method>(question: Question<M>): () => void {
    const { method, params, to, insist = false, once = false, needs } = question;
    const { sent, answered, failed } = question;
    if (this.#isClosed) {
      failed(closed());
      return () => {};
    }
    if (once && this.#send === undefined) {
      failed(away());
      return () => {};
    }
    const id = crypto.randomUUID();
    const frame: Frame = {
      type: 'req',
      id,
      method,
      params,
      ...(to === undefined ? {} : { to }),
    };
    if (isTooBig(frame)) {
      failed(AskError.own('too_big', 'this is larger than a box takes'));
      return () => {};
    }
    const open: Open = {
      frame,
      insist,
      once,
      needs,
      isCommand: onlyOnce.has(method),
      sent,
      parts: [],
      patience: Math.max(this.#patience, slow.get(method) ?? 0),
      finish: (parts) => {
        // A detail has one part for each question: put together, these would be a piece of it.
        const isWhole = method !== 'detail.get' || parts.length === 1;
        const result = isWhole ? mergeParts(parts) : undefined;
        const read = requests.readResult(method, result);
        if (read) answered(read.result, read.leftOut);
        else failed(AskError.own('bad_answer', `the answer to ${method} made no sense`));
      },
      fail: failed,
    };
    this.#open.set(id, open);
    this.#put(open);
    return () => {
      this.#forget(id);
    };
  }

  // The same as a promise, for what is only read. Once `signal` is over nobody waits for it any more, and it
  // is not asked again.
  read<M extends Method>(
    method: M,
    params: Requests[M]['params'],
    to?: string,
    signal?: AbortSignal,
  ): Promise<Requests[M]['result']> {
    const { promise, resolve, reject } = Promise.withResolvers<Requests[M]['result']>();
    const unwanted = (): void => {
      reject(AskError.own('closed', 'nobody waits for this any more'));
    };
    if (signal?.aborted === true) {
      unwanted();
      return promise;
    }
    const stop = this.ask({ method, params, to, answered: resolve, failed: reject });
    signal?.addEventListener('abort', () => {
      stop();
      unwanted();
    });
    return promise;
  }

  // The same for what belongs to the line that is up.
  once<M extends Method>(method: M, params: Requests[M]['params']): Promise<Requests[M]['result']> {
    const { promise, resolve, reject } = Promise.withResolvers<Requests[M]['result']>();
    this.ask({ method, params, once: true, answered: resolve, failed: reject });
    return promise;
  }

  // An answer to nothing that is open is left alone: to a question dropped, or a second one.
  answer(frame: Extract<Frame, { type: 'res' }>): void {
    const open = this.#open.get(frame.id);
    if (open === undefined) return;
    if (!frame.ok) {
      this.#forget(frame.id);
      open.fail(new AskError(frame.error));
      return;
    }
    open.parts.push(frame.result);
    if (frame.more === true) {
      this.#wait(open);
      return;
    }
    this.#forget(frame.id);
    open.finish(open.parts);
  }

  // The line is up: everything still open is asked again, in the order it was first asked. `features`: what
  // the box at the other end can do.
  ready(send: Send, features: readonly string[]): void {
    this.#send = send;
    for (const [id, open] of this.#open) {
      if (open.needs === undefined || features.includes(open.needs)) this.#put(open);
      else {
        this.#forget(id);
        open.fail(AskError.own('no_answer', 'another box answers now, which cannot do this'));
      }
    }
  }

  lost(): void {
    this.#send = undefined;
    for (const { timer } of this.#open.values()) clearTimeout(timer);
    const over = [...this.#open].filter(([, { once, isCommand }]) => once || isCommand);
    for (const [id, { once, fail }] of over) {
      this.#open.delete(id);
      // A command may have arrived, so it is no `away`.
      fail(once ? away() : AskError.own('no_answer', 'the line broke before the box had answered'));
    }
  }

  close(): void {
    this.lost();
    this.#isClosed = true;
    const left = [...this.#open.values()];
    this.#open.clear();
    for (const { fail } of left) fail(closed());
  }

  #forget(id: string): void {
    clearTimeout(this.#open.get(id)?.timer);
    this.#open.delete(id);
  }

  #put(open: Open): void {
    if (this.#send === undefined) return;
    open.parts = [];
    this.#wait(open);
    this.#send(open.frame);
    open.sent?.();
  }

  #wait(open: Open): void {
    clearTimeout(open.timer);
    open.timer = setTimeout(() => {
      if (open.insist) {
        this.#put(open);
        return;
      }
      if (open.frame.type === 'req') this.#forget(open.frame.id);
      open.fail(AskError.own('no_answer', 'the box did not answer in time'));
    }, open.patience);
  }
}
