import type { Entry } from '@flux/protocol';
import { entry } from '@flux/protocol';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { LogOptions, LogStore, Taken } from '../log-store.ts';
import { logStore } from '../log-store.ts';

// Boxes with made-up names, stores in a temp folder, and entries written by hand as other boxes
// would have written them.

type Fields = Partial<Pick<Entry, 'session' | 'term'>> & { stamp?: number; time?: number };

export interface Writer {
  log: string;
  // The text of the next entry of this log.
  text: (kind: string, body: unknown, fields?: Fields) => string;
}

export interface LogWorld {
  folder: string;
  open: (options?: Partial<LogOptions>) => LogStore;
  close: () => void;
}

const boxId = (name: string): string => name.padEnd(22, '_');

const limited = boxId('limited');

const logWorld = (): LogWorld => {
  const folder = mkdtempSync(join(tmpdir(), 'flux-log-'));
  const opened: LogStore[] = [];
  return {
    folder,
    open: (options = {}) => {
      const store = logStore({
        file: join(folder, 'log.db'),
        box: boxId('me'),
        version: '3.0.0',
        isFull: (box) => box !== limited,
        now: () => 1000,
        ...options,
      });
      opened.push(store);
      return store;
    },
    close: () => {
      for (const store of opened) {
        try {
          store.close();
        } catch {
          // The test closed it.
        }
      }
      rmSync(folder, { recursive: true, force: true });
    },
  };
};

const writer = (box: string, name = 'run1'): Writer => {
  const log = `${boxId(box)}.${name}`;
  let seq = 0;
  return {
    log,
    text: (kind, body, { stamp, time = 5, session, term } = {}) => {
      seq += 1;
      const text = JSON.stringify({
        log,
        seq,
        stamp: stamp ?? seq,
        time,
        kind,
        session,
        term,
        body,
      });
      return text;
    },
  };
};

// All must go in, or the test is about nothing.
const give = (store: LogStore, ...texts: string[]): void => {
  const results = store.take(texts);
  const wrong = results.find((one: Taken) => one !== 'taken');
  if (wrong !== undefined) throw new TypeError(`an entry was not taken: ${wrong}`);
};

const table = (folder: string, name: string): Record<string, unknown>[] => {
  const db = new DatabaseSync(join(folder, 'log.db'), { readOnly: true });
  const rows = db.prepare(`SELECT * FROM ${name} ORDER BY 1, 2`).all();
  db.close();
  return rows;
};

// The files in which these words stand, wherever in them, as anyone finds them who gets the files.
const filesWith = (folder: string, words: string): string[] =>
  readdirSync(folder).filter((name) => readFileSync(join(folder, name)).includes(words));

// Damages the file as a bad disk would.
const edit = (folder: string, statement: string): void => {
  const db = new DatabaseSync(join(folder, 'log.db'));
  db.exec(statement);
  db.close();
};

const bodies = (texts: readonly string[]): unknown[] =>
  texts.map((text) => {
    const reading = entry.read(text);
    return reading.ok && reading.value.type === 'entry' ? reading.value.body : text;
  });

export const logs = {
  world: logWorld,
  writer,
  boxId,
  session: (box: string, name = 's1'): string => `${boxId(box)}-${name}`,
  give,
  table,
  edit,
  filesWith,
  bodies,
  limited,
};
