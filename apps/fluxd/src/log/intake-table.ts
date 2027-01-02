import type { DatabaseSync } from 'node:sqlite';

// The table of what each limited member brought on the last day it brought anything (`intake.ts`).
//
// It is no step of `open-file.ts`, but made in the step that first counts something: on a full disk a file
// that lacks a step cannot be opened, and every box would lack it right after the update. Most boxes never
// meet a limited member, and have no such table.
//
// A few rows at most, so it has no index. In as few words as can be: the list of tables has to fit on the
// first page (`fact-tables.ts`). It does so too after going back to rc.3, whose own tables take more words,
// unless the log was mended before.

export const intakeTable = {
  isThere: (db: DatabaseSync): boolean =>
    db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'intake'").get() !==
    undefined,
  make: (db: DatabaseSync): void => {
    db.exec('CREATE TABLE IF NOT EXISTS intake(box,day,logs,bytes)');
  },
};
