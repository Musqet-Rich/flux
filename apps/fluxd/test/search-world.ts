import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

import type { LogStore } from '../src/log/log-store.ts';
import { logStore } from '../src/log/log-store.ts';
import type { Search } from '../src/search/open-search.ts';
import { openSearch } from '../src/search/open-search.ts';
import { BOX } from './box-log.ts';
import { tempFolder } from './temp-folder.ts';

type Later = NonNullable<Parameters<typeof openSearch>[0]['later']>;

export interface SearchWorld {
  readonly folder: string;
  // Of the index.
  readonly path: string;
  readonly store: LogStore;
  readonly warnings: string[];
  // Opens a session, or gives it another title.
  readonly created: (session: string, title?: string) => void;
  readonly renamed: (session: string, title: string) => void;
  readonly say: (session: string, text: string, by?: 'operator' | 'agent' | 'flux') => void;
  // Many at once, which is one write.
  readonly sayAll: (session: string, texts: readonly string[]) => void;
  // The agent is given a message in a turn, or it goes back to the queue.
  readonly given: (session: string, id: string, turn: string, text: string) => void;
  readonly back: (session: string, id: string, text: string) => void;
  readonly deleted: (session: string, isDeleted?: boolean) => void;
  // Opens the search anew, as a fluxd does that starts.
  readonly start: () => void;
  readonly stop: () => void;
  // Does what the index has to do, up to so many steps, or until nothing is left.
  readonly work: (steps?: number) => void;
  readonly ask: (text: string) => ReturnType<ReturnType<Search['asker']>>;
  readonly forget: (session: string, mayGo?: () => boolean) => Promise<void>;
  readonly asker: () => ReturnType<Search['asker']>;
  // The sessions and texts of what is found.
  readonly found: (text: string) => Promise<string[]>;
  readonly pass: (time: number) => void;
  // The files of the index with these letters in them.
  readonly filesWith: (letters: string) => string[];
}

export const sessionOf = (name: string): string => `${BOX}-${name}`;

// Hours of cleaning are not waited for: only what is due soon is done.
const soon = 60_000;

// What is due soon, done only when a test says so.
const byHand = (): { later: Later; work: SearchWorld['work'] } => {
  const due = new Set<() => void>();
  return {
    later: (step, wait) => {
      const one = (): void => {
        due.delete(one);
        step();
      };
      if (wait < soon) due.add(one);
      return () => {
        due.delete(one);
      };
    },
    work: (steps = Infinity) => {
      for (let done = 0; done < steps; done += 1) {
        const [next] = due;
        if (next === undefined) return;
        next();
      }
    },
  };
};

const writes = (
  store: LogStore,
): Pick<SearchWorld, 'created' | 'renamed' | 'say' | 'sayAll' | 'given' | 'back' | 'deleted'> => {
  let count = 0;
  const nextId = (): string => `m${String((count += 1))}`;
  return {
    created: (session, title = 'A title') => {
      const body = { agent: 'claude', title, message: { text: 'Hello' } };
      store.append([{ kind: 'session.created', session, body }]);
    },
    renamed: (session, title) => {
      store.append([{ kind: 'session.mark', session, body: { name: 'title', value: title } }]);
    },
    say: (session, text, by = 'agent') => {
      const body = { turn: 't1', text, ...(by !== 'agent' && { id: nextId(), from: by }) };
      const kind = by === 'agent' ? 'msg.agent' : 'msg.user';
      store.append([{ kind, session, term: 1, body }]);
    },
    sayAll: (session, texts) => {
      const bodies = texts.map((text) => ({ turn: 't1', text }));
      store.append(bodies.map((body) => ({ kind: 'msg.agent', session, term: 1, body })));
    },
    given: (session, id, turn, text) => {
      const item = { id, from: 'operator', mode: 'queue', status: 'given', turn } as const;
      store.append([
        { kind: 'queue', session, term: 1, body: item },
        { kind: 'msg.user', session, term: 1, body: { id, from: 'operator', turn, text } },
      ]);
    },
    back: (session, id, text) => {
      const item = { id, from: 'operator', mode: 'steer', status: 'waiting' } as const;
      store.append([{ kind: 'queue', session, term: 1, body: { ...item, message: { text } } }]);
    },
    deleted: (session, isDeleted = true) => {
      store.append([{ kind: 'session.deleted', session, body: { deleted: isDeleted } }]);
    },
  };
};

type Opened = Pick<
  SearchWorld,
  'start' | 'stop' | 'asker' | 'ask' | 'found' | 'work' | 'warnings' | 'forget'
>;

const opens = (path: string, store: LogStore): Opened => {
  const { later, work } = byHand();
  const warnings: string[] = [];
  const warn = (sentence: string): void => {
    warnings.push(sentence);
  };
  let search = openSearch({ path, store, warn, later });
  let asker = search.asker();
  return {
    warnings,
    work,
    stop: () => {
      search.close();
    },
    start: () => {
      search = openSearch({ path, store, warn, later });
      asker = search.asker();
    },
    forget: (session, mayGo = () => true) => search.forget(session, mayGo),
    asker: () => search.asker(),
    ask: (text) => asker(text),
    found: async (text) => {
      const answer = await asker(text);
      if ('error' in answer) throw new TypeError(answer.error.text);
      return answer.hits.map((hit) => `${hit.session.slice(BOX.length + 1)}: ${hit.text}`);
    },
  };
};

// A real log and a search index beside it, which does nothing by itself.
export const searchWorld = async (): Promise<SearchWorld> => {
  const folder = await tempFolder();
  const path = join(folder, 'search.db');
  let time = 1_000_000;
  const store = logStore({
    file: join(folder, 'log.db'),
    box: BOX,
    version: '3.0.0',
    isFull: () => true,
    now: () => time,
  });
  const opened = opens(path, store);
  onTestFinished(() => {
    opened.stop();
    store.close();
  });
  return {
    folder,
    path,
    store,
    ...writes(store),
    ...opened,
    pass: (more) => {
      time += more;
    },
    filesWith: (letters) =>
      readdirSync(folder).filter(
        (name) =>
          name.startsWith('search.db') && readFileSync(join(folder, name)).includes(letters),
      ),
  };
};
