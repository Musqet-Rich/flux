import { expect, test } from 'vitest';

import { benchWords } from '../../test/bench-words.ts';
import { managedIn } from '../../test/managed-in.ts';
import { piOnBench } from '../../test/pi-on-bench.ts';
import { runningBox } from '../../test/running-box.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

test('a Builder on Pi, which nobody can ask for a report: Flux writes them all', async () => {
  const folder = await tempFolder();
  const { runs } = await piOnBench();
  const nothing = scriptedAgent(() => []);
  const box = await runningBox(nothing, { in: folder, ...(await runs(folder)) });
  const { session, orderAll, begin, stops, told, reports } = managedIn(box, 'pi');
  await orderAll('a question');
  expect(box.bodies('note', session)).toEqual([]);
  expect(told()).toEqual(['no_report manager']);
  await begin(benchWords.long);
  expect(stops.operator()).toBe('started');
  await box.turns(session, 2);
  expect(told()).toEqual(['no_report manager', 'stopped none']);
  expect(reports()[1]?.status).toBe('Stopped by the operator.');
});
