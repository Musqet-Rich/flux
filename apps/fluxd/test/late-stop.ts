import type { Bench } from '../../../packages/pretend-fluxd/src/index.ts';

// More than a page of them (2-messages-versions, 2.4).
const enough = 60;
const names = (params: unknown): boolean =>
  typeof params === 'object' &&
  params !== null &&
  Object.entries(params).some(([key, value]) => key === 'name' && value === 'session.stop');
const isStop = (message: object): boolean => 'params' in message && names(message.params);

// As on a slow machine: a stop reaches the box only once its agent has written more than a page.
export const lateStop = (bench: Bench): Bench => ({
  ...bench,
  open: (events) => {
    let written = 0;
    const late: object[] = [];
    const line = bench.open({
      ...events,
      frame: (frame) => {
        events.frame(frame);
        written += JSON.stringify(frame).split('msg.agent').length - 1;
        if (written < enough) return;
        for (const stop of late.splice(0)) line.send(stop);
      },
    });
    const send = (message: object): void => {
      if (isStop(message)) late.push(message);
      else line.send(message);
    };
    return { ...line, send };
  },
});
