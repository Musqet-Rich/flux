import type { CommandState, ListedCommand } from './commander.ts';
import type { Watchable, Watched } from './watched.ts';
import { watched } from './watched.ts';

// The commands that are not done, in the order they were given, so that a screen that closes loses
// nothing. One that is done or was withdrawn goes by itself, any other when it is dismissed.
export class CommandList {
  readonly view: Watchable<readonly ListedCommand[]> = watched<readonly ListedCommand[]>([]);

  add(command: Omit<ListedCommand, 'state'>, state: Watched<CommandState>): void {
    const { id } = command;
    this.view.set([...this.view.now(), { ...command, state: state.now() }]);
    state.watch(() => {
      const now = state.now();
      const isWithdrawn = now.state === 'refused' && now.code === 'cancelled';
      if (now.state === 'done' || isWithdrawn) this.remove(id);
      else this.#replace(id, now);
    });
  }

  remove(id: string): void {
    this.view.set(this.view.now().filter((one) => one.id !== id));
  }

  #replace(id: string, state: CommandState): void {
    const all = this.view.now();
    const at = all.findIndex((one) => one.id === id);
    const before = all[at];
    if (before !== undefined) this.view.set(all.with(at, { ...before, state }));
  }
}
