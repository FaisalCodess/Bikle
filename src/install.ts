/** Putting the game on the home screen or the desktop, in a window of its own. */
interface Offer extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let offer: Offer | null = null;
let told: () => void = () => {};
let done = false;
const app = matchMedia('(display-mode: standalone)').matches || !!(navigator as { standalone?: boolean }).standalone;

// The browser makes its offer once, soon after the page has loaded, and it can only be taken up from a click.
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  offer = e as Offer;
  told();
});
addEventListener('appinstalled', () => {
  offer = null;
  done = true;
  told();
});
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => {}));

/** Called whenever the answer of `installState` may have changed. */
export const onInstall = (f: () => void): void => void (told = f);

export type InstallState = 'app' | 'installed' | 'ready' | 'by hand';
export function installState(): InstallState {
  return app ? 'app' : done ? 'installed' : offer ? 'ready' : 'by hand';
}

/** Where to find it in a browser that makes no offer. */
export function installHelp(): string {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'Press the Share button in Safari, then “Add to Home Screen”.';
  if (/Android/.test(ua)) return 'Open the browser’s menu, then press “Add to Home screen”.';
  if (/Edg\//.test(ua)) return 'Open Edge’s menu, then “More tools”, “Apps”, “Install this site as an app”.';
  if (/Chrome\//.test(ua)) return 'Open Chrome’s menu, then “Cast, save and share”, “Install page as app”.';
  if (/Safari\//.test(ua)) return 'Open the File menu in Safari, then press “Add to Dock”.';
  return 'This browser can’t install games. Chrome and Edge can.';
}

export async function install(): Promise<void> {
  if (!offer) return;
  const o = offer;
  await o.prompt();
  if ((await o.userChoice).outcome === 'accepted') done = true;
  offer = null; // it works only once
  told();
}
