import { rcFormat } from '@flux/protocol';

import { Answers } from '../src/answers/answers.ts';
import { openBox } from '../src/open-box.ts';
import { bareBox } from './bare-box.ts';
import { filesIn } from './files-in.ts';

// A program with a box, `ask-much.ts <folder>`, to be run with little memory. One member asks on
// four lines, each time with as much as a message can hold, and never reads an answer. It
// says how many questions were taken before each line was ended.
const box = await openBox(process.argv[2] ?? '', () => 1000);
const answers = new Answers({
  self: box.id,
  store: box.log.store,
  members: box.members,
  ...bareBox,
  attachments: filesIn(process.argv[2] ?? ''),
  now: () => 1000,
  version: '3.0.0',
  features: [],
  warn: () => {},
});
// It costs about fifteen times as much once it is read.
const params = `{"x":[${'[],'.repeat(340_000)}[]]}`;
const taken: number[] = [];
for (const _ of Array.from({ length: 4 })) {
  const line = { isOver: false };
  let count = 0;
  const answering = answers.serve({
    id: 'an-app'.padEnd(22, '_'),
    type: 'app',
    by: 'them',
    silent: () => 0,
    send: () => {},
    close: () => {
      line.isOver = true;
    },
  });
  answering.frame({ type: 'hello', version: '3', features: [], clock: 1, rcFormat });
  while (!line.isOver && count < 300) {
    count += 1;
    const asked: unknown = JSON.parse(params);
    answering.frame({ type: 'req', id: 'a', method: 'sessions.list', params: asked });
  }
  taken.push(count);
}
console.log(JSON.stringify(taken));
box.close();
