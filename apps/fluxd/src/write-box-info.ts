import type { BoxInfo, OfferedAgent } from '@flux/protocol';

import { EntryRefusedError } from './log/entry-refused-error.ts';
import type { LogStore } from './log/log-store.ts';

export interface SaidOfBox extends Pick<BoxInfo, 'diskLow' | 'opensRefused'> {
  name?: string;
  version: string;
  features: string[];
  system?: string;
  relays: string[];
  agents?: OfferedAgent[];
}

export interface WriteBoxInfo {
  readonly store: LogStore;
  // Says a sentence to the operator.
  readonly warn: (sentence: string) => void;
}

const noRelays = 'the setting `relays` has an address that cannot be told to others, so none is.';
const noAgents = 'what the agents of this box offer cannot be told to others, so it is not.';

// Relays come from a setting and what agents offer from them, and what is wrong with either must not
// keep this box from writing.
export const writeBoxInfo = (
  { store, warn }: WriteBoxInfo,
  { relays, agents, ...always }: SaidOfBox,
): void => {
  const offer = agents && { agents };
  const ways: { body: object; lacks: string[] }[] = [
    { body: { ...always, relays, ...offer }, lacks: [] },
    { body: { ...always, ...offer }, lacks: [noRelays] },
    { body: { ...always, relays }, lacks: [noAgents] },
    { body: always, lacks: [noRelays, noAgents] },
  ];
  const isWritten = ({ body, lacks }: (typeof ways)[number], at: number): boolean => {
    try {
      store.append([{ kind: 'box.info', body }]);
    } catch (error) {
      if (error instanceof EntryRefusedError && at < ways.length - 1) return false;
      throw error;
    }
    for (const sentence of lacks) warn(sentence);
    return true;
  };
  ways.some((way, at) => isWritten(way, at));
};
