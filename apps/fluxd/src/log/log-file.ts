import type { DatabaseSync, StatementSync } from 'node:sqlite';

import { DiskFullError } from './disk-full-error.ts';
import { explaining } from './explaining.ts';
import { inOneStep } from './in-one-step.ts';
import type { OpenFile } from './open-file.ts';
import { openFile } from './open-file.ts';

// The SQLite file of the log. `entries` and `clocks` are what it is for. Every table whose name
// starts with `d_` is worked out from the entries and may be thrown away (1-log, 2.4).

type Build = (where: 'file' | 'memory') => void;

export interface LogFile {
  // Another one after a disk that was full has room again.
  readonly db: DatabaseSync;
  // Prepares each statement once.
  sql: (text: string) => StatementSync;
  // All or nothing, and once it returns the drive has the data.
  inOneStep: <T>(run: () => T) => T;
  // After a step that took something away for good. SQLite writes over it in the file, but only once
  // it moves the step there, and the side file has the old text until then. If the disk is full or
  // somebody else is reading the file, the step still stands, and this is tried again after each
  // later one and at the next start.
  wipe: () => void;
  // For what is worked out from the entries. If the disk has no room for it, it is built in memory,
  // and in the file by the first later step for which there is room.
  workOut: (build: Build) => void;
}

interface Desk {
  path: string;
  now: OpenFile['first'];
  again: OpenFile['again'];
  statements: Map<string, StatementSync>;
  // What is only in memory yet.
  owed: Build | undefined;
}

const buildInMemory = ({ now }: Desk, build: Build): void => {
  inOneStep(now.db, () => {
    build('memory');
  });
};

const makeWritable = (desk: Desk): void => {
  const { now, statements, owed } = desk;
  if (!now.isFixed) return;
  desk.now = desk.again();
  now.db.close();
  statements.clear();
  // It was in the memory of the other. The step that is to put it in the file may fail.
  if (owed !== undefined) buildInMemory(desk, owed);
};

const step = <T>(desk: Desk, run: () => T): T => {
  makeWritable(desk);
  const result = inOneStep(desk.now.db, () => {
    desk.owed?.('file');
    return run();
  });
  desk.owed = undefined;
  desk.now.side.tryAgain();
  return result;
};

const workOut = (desk: Desk, build: Build): void => {
  try {
    explaining.run(desk.path, () => {
      step(desk, () => {
        build('file');
      });
    });
  } catch (error) {
    if (!(error instanceof DiskFullError)) throw error;
    buildInMemory(desk, build);
    desk.owed = build;
  }
};

// `all` and `write` are for tests, see `openFile`.
export const logFile = (
  path: string,
  ...more: [all?: readonly string[], write?: (path: string) => void]
): LogFile => {
  const { first, again } = openFile(path, ...more);
  const desk: Desk = { path, now: first, again, statements: new Map(), owed: undefined };
  return {
    get db(): DatabaseSync {
      return desk.now.db;
    },
    sql: (text) => {
      const known = desk.statements.get(text) ?? desk.now.db.prepare(text);
      desk.statements.set(text, known);
      return known;
    },
    inOneStep: (run) => explaining.run(path, () => step(desk, run)),
    wipe: () => {
      explaining.run(path, desk.now.side.empty);
    },
    workOut: (build) => {
      workOut(desk, build);
    },
  };
};
