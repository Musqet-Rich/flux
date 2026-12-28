import { features } from '@flux/protocol';

import type { SessionParts } from './session-parts.ts';

// A box that lacks a feature the network requires could misread who owns what, so it runs no
// sessions (2-messages-versions, 2.6).
export const lacksFeature = ({ log, features: have }: SessionParts): boolean =>
  log.values('setting').some(({ body }) => {
    const required = features.requiredBy(body.name, body.value);
    return required !== undefined && !have.includes(required);
  });
