// @full-writes
import { closeSync, copyFileSync, openSync, writeSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, onTestFinished, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';
import { handApp } from '../../test/hand-app.ts';
import { bareBox } from '../../test/bare-box.ts';
import type { LogStore } from '../log/log-store.ts';
import { logStore } from '../log/log-store.ts';
import { logs } from '../log/test/logs.ts';
import { Answers } from './answers.ts';

const { say } = drafts;

// As a bad disk would: one entry cannot be found, nor one page of what is worked out.
const damage = (file: string, word: string): void => {
  const db = new DatabaseSync(file);
  db.prepare('DELETE FROM entries WHERE instr(text, ?) > 0').run(word);
  const row = db.prepare("SELECT rootpage AS page FROM sqlite_schema WHERE name = 'd_facts'").get();
  db.close();
  const at = openSync(file, 'r+');
  writeSync(at, Buffer.alloc(4096, 0x5a), 0, 4096, (Number(row?.['page']) - 1) * 4096);
  closeSync(at);
};

const now = (): number => 1_000_000;

const start = (file: string, { box }: Awaited<ReturnType<typeof answersWorld>>): LogStore => {
  const isFull = (id: string): boolean => box.members.isFull(id);
  const store = logStore({ file, box: box.id, version: '3.0.0', isFull, now });
  onTestFinished(store.close);
  return store;
};

test('an entry that was missing after the log was mended reaches an app that has the page', async () => {
  const world = await answersWorld();
  const { box, session, append } = world;
  append(say(session, 'one'), say(session, 'two'), say(session, 'three'));
  const file = `${world.file}.copy`;
  for (const end of ['', '-wal']) copyFileSync(world.file + end, file + end);
  const texts = world.store.after(world.store.log, 0);
  damage(file, '"two"');
  const store = start(file, world);
  expect(store.putAside).toContain(`${file}.damaged-1`);
  expect(store.odd().damaged).toBe(1);

  const answers = new Answers({
    self: box.id,
    store,
    members: box.members,
    ...bareBox,
    attachments: world.attachments,
    now,
    version: '3.0.0',
    features: [],
    warn: () => {},
  });
  const app = handApp(answers.serve);
  app.hello();
  const page = app.parts('session.page', { session, seen: {} });
  const shown = JSON.stringify(logs.bodies(page.flatMap(({ entries }) => entries)));
  expect(shown).toContain('three');
  expect(shown).not.toContain('two');
  // Another box has it.
  store.take(texts);
  expect(store.odd().damaged).toBe(0);
  expect(app.live('entries').flatMap(({ entries }) => entries)).toEqual(
    texts.filter((text) => text.includes('"two"')),
  );
});
