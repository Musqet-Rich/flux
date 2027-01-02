import { existsSync } from 'node:fs';

export interface SystemdPrograms {
  readonly systemctl: string;
  readonly loginctl: string;
}

// systemd makes this folder when it starts the computer. It can also be installed without that, as in a container.
const mark = '/run/systemd/system';

// What systemd is asked with, or nothing if it does not run here.
export const systemdPrograms = (): SystemdPrograms | undefined =>
  existsSync(mark) ? { systemctl: '/bin/systemctl', loginctl: '/bin/loginctl' } : undefined;
