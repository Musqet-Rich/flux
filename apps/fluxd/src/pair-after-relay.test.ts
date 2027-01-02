// @full-writes
import { expect, onTestFinished, test } from 'vitest';

import { atTerminal } from '../test/at-terminal.ts';
import { badRelay } from '../test/bad-relay.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { startBox } from './start-box.ts';

test('`fluxd pair` shows a link once the relay has let the box in, and none right after another relay was set', async () => {
  const [first, second] = [await badRelay(), await badRelay()];
  const env = { FLUXD_RELAY: first.url.origin };
  const box = await startBox({
    env,
    home: await tempFolder(),
    warn: () => {},
    fault: () => {},
  });
  onTestFinished(box.close);
  const { folder } = box;
  const early = atTerminal(folder, 'pair');
  await early.until(`at the relay ${first.url.origin}, for`);
  expect(early.screen()).not.toContain('#');
  await (await first.callers.next()).letIn();
  expect(await early.until('Ctrl-C ends it.')).toContain(`${first.url.origin}/#`);

  const set = atTerminal(folder, 'relay', 'set', second.url.origin);
  await set.answer('(yes/no)', 'yes');
  expect(await set.code).toBe(0);
  const later = atTerminal(folder, 'pair');
  await later.until(`at the relay ${second.url.origin}, for`);
  await box.close();
  expect(await later.code).toBe(1);
  expect(later.screen()).not.toContain('#');
});
