import { SettingError } from './setting-error.ts';

// Whether to believe the X-Forwarded-For of a reverse proxy. It is never guessed. Another value is
// refused, since either guess is bad: everybody would share one limit, or nobody would have one.
export const trustProxy = (env: NodeJS.ProcessEnv): boolean => {
  const set = (env['FLUX3_TRUST_PROXY'] ?? '').trim();
  if (set !== '' && set !== '0' && set !== '1')
    throw new SettingError('FLUX3_TRUST_PROXY', '0 or 1');
  return set === '1';
};
