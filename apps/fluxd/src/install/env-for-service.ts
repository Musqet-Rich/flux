import { keptFrom } from '../service/kept-from.ts';
import type { ServiceHere } from './service-here.ts';

// The variables by which the service will find its box: a file of the service that is still there keeps its
// own where this terminal sets none, as `fluxd service install` does it.
export const envForService = (
  env: NodeJS.ProcessEnv,
  service: ServiceHere | undefined,
): NodeJS.ProcessEnv =>
  service === undefined || service.now.trouble !== undefined
    ? env
    : { ...env, ...keptFrom(env, service.now) };
