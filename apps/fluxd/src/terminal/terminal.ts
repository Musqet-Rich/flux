// The terminal at which a command was typed, as the running fluxd sees it.
export interface Terminal {
  say: (text: string) => void;
  // The line typed after this question, without what was typed before it. Nothing if the terminal is
  // gone: then there is no answer, and never a yes. One question at a time.
  ask: (question: string) => Promise<string | undefined>;
  // Aborted once the command was ended there, or its line broke.
  gone: AbortSignal;
}
