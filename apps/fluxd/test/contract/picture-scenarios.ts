import type { ShownPicture } from '../../src/agent/agent.ts';
import { A, B } from './message-ids.ts';
import type { Scenario } from './scenario.ts';
import { scenarioParts } from './scenario-parts.ts';

const { shell, opened, spent } = scenarioParts;

// Eight pixels by eight, all grey. A real one, as a real program looks at it.
const picture: ShownPicture = {
  kind: 'png',
  bytes: Buffer.from(
    [
      'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAD0lEQVR4nGNowAEYhpYEAILz', // secrets-allow: a picture
      'YAGc7g8kAAAAAElFTkSuQmCC',
    ].join(''),
    'base64',
  ),
};

export const pictureScenarios: readonly Scenario[] = [
  {
    // The model is shown the picture of a message that opens a turn, and of one that is read during
    // it, and both messages can be found in the history.
    name: 'pictures',
    answerTo: ({ pictures, result }) =>
      result
        ? { say: `then ${pictures.join(' ')}` }
        : shell(`sleep 1; echo first ${pictures.join(' ')}`),
    run: async ({ session, next }) => {
      session.send({ id: A, text: 'MARK-one', pictures: [picture] });
      await next('tool-started');
      session.send({ id: B, text: 'MARK-two', pictures: [picture] });
      await next('turn-ended');
    },
    expected: [
      ...opened,
      'tool-started Bash',
      'b waiting',
      'tool-ended: first image/png 72',
      'b read',
      'text: then image/png 72',
      `finished [a b] ${spent(2)} files=0`,
    ],
    read: [A, B],
  },
];
