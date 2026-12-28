import type { SettingValues } from '@flux/protocol';

import type { ValuesView } from '../connection/value-list.ts';
import type { Watched } from '../connection/watched.ts';
import type { KeptText } from './kept-text.ts';
import { valuesNow } from './values-now.ts';

type Mode = SettingValues['send'];

// What a normal send does (4-session-life, 3.3). Until the settings are there, it does what it did
// when this device last knew them.
export const sendMode = (values: Watched<ValuesView>, kept: KeptText): Watched<Mode> => {
  const usual = valuesNow.setting([], 'send') ?? 'steer';
  const before = kept.now();
  let mode: Mode = before === 'steer' || before === 'queue' ? before : usual;
  const look = (): void => {
    const { state, values: all } = values.now();
    if (state !== 'ready' && state !== 'catching_up') return;
    const next = valuesNow.setting(all, 'send') ?? usual;
    if (next === mode) return;
    mode = next;
    kept.set(next);
  };
  look();
  values.watch(look);
  return { now: () => mode, watch: values.watch };
};
