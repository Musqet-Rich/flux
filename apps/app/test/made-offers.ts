// What an agent offers on a made-up box. Not a test itself.
import type { OfferedAgent } from '@flux/protocol';

const efforts = ['low', 'medium', 'high'];

export const madeOffers = (more: Partial<OfferedAgent> = {}): OfferedAgent => ({
  id: 'claude',
  version: '1.0.0',
  own: 'default',
  models: [
    { id: 'default', name: 'Large', runs: 'made-large', efforts },
    { id: 'middle', name: 'Middle', about: 'For most work', runs: 'made-middle', efforts: ['low'] },
    { id: 'small', name: 'Small', runs: 'made-small', efforts: [] },
  ],
  ...more,
});

export const madeInfo = (name: string, agents?: OfferedAgent[]): object => ({
  name,
  version: '3.0.0',
  features: [],
  addresses: null,
  relays: null,
  ...(agents && { agents }),
});
