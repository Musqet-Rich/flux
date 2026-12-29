// What a browser says of the device it is on.
export type Device = Pick<Navigator, 'userAgent' | 'maxTouchPoints'>;

export interface Words {
  title: string;
  why: string;
  next: string;
}

// An iPad may call itself a Mac, but no Mac has a touch screen.
const isPhoneOrPad = ({ userAgent, maxTouchPoints }: Device): boolean =>
  /iPhone|iPad|iPod/u.test(userAgent) || (userAgent.includes('Macintosh') && maxTouchPoints > 1);

// The others on a Mac name Safari too, and themselves.
const isSafari = ({ userAgent }: Device): boolean =>
  /Macintosh.* Version\/.* Safari\//u.test(userAgent) &&
  !/Chrome|Chromium|Edg|OPR|Firefox/u.test(userAgent);

const cannot = "This browser can't store the secure key Flux needs.";
const known =
  "It's a known bug in Safari, and on iPhone and iPad it can affect other browsers too.";
// True before Apple has mended it in an update, and after.
const update =
  "If there's a software update from Apple, install it and try again. If that doesn't help, use";

// What to say where the browser was seen to lose the key. Its name chooses these words and nothing
// else: whether there is a pairing was decided by a try (`make-key.ts`).
export const losesKeyWords = (device: Device): Words => {
  if (isPhoneOrPad(device)) {
    return {
      title: "Flux can't pair with this device",
      why: `${cannot} ${known}`,
      next: `${update} another device.`,
    };
  }
  const title = "Flux can't pair with this browser";
  return isSafari(device)
    ? { title, why: `${cannot} ${known}`, next: `${update} another browser.` }
    : { title, why: cannot, next: 'Update it and try again, or use another browser.' };
};
