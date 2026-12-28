import type { TopicData } from '@flux/protocol';

type Shown = Pick<TopicData, 'entries' | 'stream' | 'tool'>;

// What apps and other boxes are to hear of at once, in order. `entries` are stored by then.
export type Live = { [K in keyof Shown]: { topic: K; data: Shown[K] } }[keyof Shown];
