// The app as its address serves it, played by hand. Not a test itself.
import type { ServedApp } from '../src/update/served-app.ts';

export class HandServed implements ServedApp {
  readonly own = '3.0.0';
  // The version that is served.
  is: string | undefined = undefined;
  asked = 0;
  // Whether the browser keeps anything for the next page.
  isKeeping = true;
  // What the next page is to have, once it was asked for.
  handed: (() => string) | undefined;

  readonly version = (): Promise<string | undefined> => {
    this.asked += 1;
    return Promise.resolve(this.is);
  };
  readonly keeps = (): boolean => this.isKeeping;
  readonly load = (written: () => string): void => {
    this.handed = written;
  };
  readonly written = (): undefined => undefined;
}
