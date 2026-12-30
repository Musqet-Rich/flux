// A browser's part of the notifications, played by hand. Not a test itself.
import type { PushSignUp } from '@flux/protocol';

import type { PushBrowser, PushMay } from '../src/push/push-browser.ts';

export class HandPush implements PushBrowser {
  is: PushMay = 'not-asked';
  // What the person says when they are asked.
  says: PushMay = 'allowed';
  signedUp: PushSignUp | undefined;
  // What the browser does instead of signing up.
  fault: Error | undefined;
  asked = 0;
  #count = 0;

  readonly may = (): PushMay => this.is;

  readonly request = (): Promise<void> => {
    this.asked += 1;
    this.is = this.says;
    return Promise.resolve();
  };

  readonly has = (): Promise<PushSignUp | undefined> => Promise.resolve(this.signedUp);

  readonly signUp = (key: string): Promise<PushSignUp> => {
    if (this.fault !== undefined) return Promise.reject(this.fault);
    this.#count += 1;
    const endpoint = `https://push.example.net/${String(this.#count)}`;
    this.signedUp = { key, endpoint, p256dh: 'p', auth: 'a' };
    return Promise.resolve(this.signedUp);
  };

  readonly signOff = (): Promise<void> => {
    this.signedUp = undefined;
    return Promise.resolve();
  };
}
