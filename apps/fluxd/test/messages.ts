// Collects what a process says and lets a test wait for a message of one type.
export type Message = Readonly<Record<string, unknown>>;

export interface Messages {
  readonly all: Message[];
  readonly hear: (message: Message) => void;
  readonly next: (type: string) => Promise<Message>;
}

export const messages = (): Messages => {
  const all: Message[] = [];
  let wake = Promise.withResolvers<void>();
  const next = async (type: string): Promise<Message> => {
    const found = all.find((message) => message['type'] === type);
    if (found) return found;
    await wake.promise;
    return next(type);
  };
  return {
    all,
    hear: (message) => {
      all.push(message);
      wake.resolve();
      wake = Promise.withResolvers();
    },
    next,
  };
};
