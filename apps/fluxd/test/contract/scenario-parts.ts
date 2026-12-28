import type { Running } from '../running-agent.ts';
import { A } from './message-ids.ts';
import type { Answer } from './pretend-server.ts';

const shell = (command: string, more: object = {}): Answer => ({
  tool: 'Bash',
  input: { command, description: 'made up', ...more },
});
const opened = ['a waiting', 'turn-opened message', 'a read', 'model sonnet'];
// What so many requests used, each as pretend-server.ts says, at so many millionths of a dollar.
const spent = (requests: number, price = 141): string =>
  [
    `in=${10 * requests} read=${30 * requests} write=${8 * requests}+${12 * requests}`,
    `out=${5 * requests} cost=${((price * requests) / 1e6).toFixed(6)}`,
  ].join(' ');
const oneTurn = async ({ session, next }: Running): Promise<void> => {
  session.send({ id: A, text: 'MARK-one' });
  await next('turn-ended');
};
// What most scenarios are made of.
export const scenarioParts = { shell, opened, spent, oneTurn };
