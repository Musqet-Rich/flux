import { SettingError } from './setting-error.ts';
import { V2PortError } from './v2-port-error.ts';

const codeOf = (error: unknown): unknown =>
  error instanceof Error && 'code' in error ? error.code : undefined;

// What stops the relay from starting, in a sentence for whoever started it. Nothing if it is a
// fault of ours, which is shown as it is.
export const whyNotStarted = (error: unknown, port?: number): string | undefined => {
  if (error instanceof SettingError || error instanceof V2PortError) return error.message;
  if (codeOf(error) === 'EADDRNOTAVAIL')
    return 'this machine does not have the address in FLUX3_RELAY_HOST.';
  if (codeOf(error) !== 'EADDRINUSE') return undefined;
  return `port ${port ?? ''} is taken by another program. Stop that one, or set FLUX3_RELAY_PORT to a free port.`;
};
