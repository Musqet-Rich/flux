interface Known {
  readonly id: string;
  readonly text: string;
  // `held`: Pi does not have it yet. `sent`: it has, and did not say what it does with it. `queued`: it
  // reads it once the tools that run now are done.
  state: 'held' | 'sent' | 'queued' | 'read' | 'dropped';
  // What Pi made of the text, as of a template of the person. By this it names one in its queue.
  words: string;
}

export interface Queued {
  // Left out for one that is not from Flux.
  readonly id?: string;
  readonly text: string;
}

export interface PiMessages {
  readonly add: (id: string, text: string) => void;
  readonly get: (id: string) => Known | undefined;
  readonly unread: () => readonly string[];
  // The one that Pi says it reads now, by its words, and nothing if it is not from Flux.
  readonly taken: (words: string) => Known | undefined;
  // Which ones these are that Pi still had in its queue, in the same order.
  readonly inQueue: (words: readonly string[]) => readonly Queued[];
}

// The messages given to one process. Pi has no ids for them.
export const piMessages = (): PiMessages => {
  const all = new Map<string, Known>();
  const queued = (): readonly Known[] =>
    [...all.values()].filter(({ state }) => state === 'queued');
  return {
    add: (id, text) => {
      // In the order in which they were given last.
      all.delete(id);
      all.set(id, { id, text, state: 'held', words: text });
    },
    get: (id) => all.get(id),
    unread: () =>
      [...all.values()]
        .filter(({ state }) => state !== 'read' && state !== 'dropped')
        .map(({ id }) => id),
    taken: (words) => queued().find((one) => one.words === words),
    inQueue: (words) => {
      // From the end, as Pi takes them from the front: of two with the same words, the one that is left
      // is the later one.
      const ours = [...queued()];
      const found = words.toReversed().map((text): Queued => {
        const at = ours.findLastIndex((one) => one.words === text);
        const [one] = at === -1 ? [] : ours.splice(at);
        return one ? { id: one.id, text: one.text } : { text };
      });
      return found.toReversed();
    },
  };
};
