import type { TopicData } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

type News = TopicData['pairing'];
export type LetInQuestion = Extract<News, { state: 'asks' }>['question'];

// How it goes with a new member that is let in from this app (3-security, 3.1).
export type LetInState =
  | { is: 'none' }
  | { is: 'opening' }
  // `until`: by the clock of the box.
  | { is: 'open'; link: string; until: number }
  // `isAnswered`: with yes. After a no it ends.
  | { is: 'asks'; question: LetInQuestion; isAnswered: boolean }
  // `isMeant`: it is the one whose digits the operator has just compared.
  | { is: 'joined'; member: string; isMeant: boolean }
  // `why`: a code of the box, or of the question that failed. `mayBeIn`: nothing was heard after a yes.
  | { is: 'ended'; why: string; mayBeIn: boolean };

type Parts = Pick<Connection, 'askOnce' | 'hear' | 'now' | 'watch'>;

// What came of the yes is not known, as the line ended or the box was silent.
const unheard: ReadonlySet<string> = new Set(['away', 'no_answer']);

const codeOf = (error: unknown): string => (error instanceof AskError ? error.code : 'unknown');

// One pairing at a time, at the box in reach. It belongs to the line it was opened on, and to what
// shows it: once that goes, the box is told. The link is held here and nowhere else, and only for as
// long as it is of use. Another pairing is opened only if a person asks for it.
export class LetIn implements Watched<LetInState> {
  readonly #parts: Parts;
  readonly #state: Watchable<LetInState> = watched<LetInState>({ is: 'none' });
  // Its id at the box.
  #pairing: string | undefined;
  // Counts the pairings, so that the answer to an earlier one is known as such.
  #tries = 0;
  #stop = (): void => {};

  constructor(parts: Parts) {
    this.#parts = parts;
  }

  readonly now = this.#state.now;
  readonly watch = this.#state.watch;

  readonly open = async (): Promise<void> => {
    this.close();
    this.#tries += 1;
    const mine = this.#tries;
    this.#state.set({ is: 'opening' });
    try {
      const { pairing, link, until } = await this.#parts.askOnce('pairing.open', { type: 'app' });
      if (mine !== this.#tries) {
        this.#cancel(pairing);
        return;
      }
      this.#pairing = pairing;
      this.#listen();
      this.#state.set({ is: 'open', link, until });
    } catch (error) {
      if (mine === this.#tries) this.#end(codeOf(error));
    }
  };

  // Whether the digits are the same.
  readonly answer = async (same: boolean): Promise<void> => {
    const [state, pairing] = [this.#state.now(), this.#pairing];
    if (state.is !== 'asks' || state.isAnswered || pairing === undefined) return;
    if (same) this.#state.set({ ...state, isAnswered: true });
    else this.#end('refused');
    try {
      await this.#parts.askOnce('pairing.answer', { pairing, question: state.question.id, same });
    } catch (error) {
      // If the line ended, that is said already.
      if (this.#pairing === pairing) this.#end(codeOf(error));
    }
  };

  // It is not wanted any more, or not shown.
  readonly close = (): void => {
    this.#tries += 1;
    const pairing = this.#pairing;
    this.#over({ is: 'none' });
    if (pairing !== undefined) this.#cancel(pairing);
  };

  // If this does not get there the line has ended, and with it the pairing.
  #cancel(pairing: string): void {
    this.#parts.askOnce('pairing.cancel', { pairing }).catch(() => {});
  }

  #listen(): void {
    const unhear = this.#parts.hear('pairing', (news) => {
      if (news.pairing === this.#pairing) this.#heard(news);
    });
    const unwatch = this.#parts.watch(() => {
      if (this.#parts.now().state !== 'ready') this.#end('away');
    });
    this.#stop = () => {
      unhear();
      unwatch();
    };
  }

  #heard(news: News): void {
    if (news.state === 'asks') {
      this.#state.set({ is: 'asks', question: news.question, isAnswered: false });
    } else if (news.state === 'joined') this.#joined(news.member);
    else this.#end(news.why);
  }

  #joined(member: string): void {
    const state = this.#state.now();
    const isMeant = state.is === 'asks' && state.isAnswered && state.question.member === member;
    this.#over({ is: 'joined', member, isMeant });
  }

  #end(why: string): void {
    const state = this.#state.now();
    const mayBeIn = unheard.has(why) && state.is === 'asks' && state.isAnswered;
    this.#over({ is: 'ended', why, mayBeIn });
  }

  #over(state: LetInState): void {
    this.#stop();
    this.#stop = () => {};
    this.#pairing = undefined;
    this.#state.set(state);
  }
}
