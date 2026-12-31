import type { Connection } from '../connection/connection.ts';

type Parts = Pick<Connection, 'values' | 'commands' | 'dismiss'>;

// What became of an update that was asked of a box counts only for the version of it that said so: a later one
// may know the command, or let somebody do it. So it goes once another one runs there, whether or not the page
// of the box is open. What is still on its way stays.
export const dropOldAnswers = ({ values, commands, dismiss }: Parts): void => {
  const running = new Map<string, string>();
  values.watch(() => {
    for (const one of values.now().values) {
      if (one.kind !== 'box.info') continue;
      const { version } = one.body;
      const before = running.get(one.box);
      running.set(one.box, version);
      if (before === undefined || before === version) continue;
      const old = commands.now().filter(({ name, to }) => name === 'box.update' && to === one.box);
      for (const { id } of old) dismiss(id);
    }
  });
};
