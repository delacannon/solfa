import { useSyncExternalStore } from 'react';

/** Chromium's install prompt event (not in the DOM typings). */
interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let prompt: InstallPrompt | null = null;
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((f) => f());

/** Registers the service worker (built app only), listens for the browser's offer to install, and takes files the installed app is opened with. */
export function setupInstall(openFile: (f: File) => void) {
  // installed app: a score opened from the file manager ("Open with Solfa") arrives here
  const queue = (window as { launchQueue?: { setConsumer(f: (p: { files?: { getFile(): Promise<File> }[] }) => void): void } }).launchQueue;
  queue?.setConsumer((p) => void p.files?.[0]?.getFile().then(openFile));

  window.addEventListener('beforeinstallprompt', (e) => {
    // keep the offer for our own button instead of the browser's banner
    e.preventDefault();
    prompt = e as InstallPrompt;
    tell();
  });
  window.addEventListener('appinstalled', () => {
    prompt = null;
    tell();
  });
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        // what loaded before the worker took control: handed over so the app opens offline from the first visit
        const urls = [location.href, ...performance.getEntriesByType('resource').map((r) => r.name)];
        reg.active?.postMessage({ type: 'cache', urls });
      })
      .catch(() => undefined);
  });
}

/** True while the browser is ready to install Solfa as an app. */
export const useCanInstall = () =>
  useSyncExternalStore(
    (f) => (watchers.add(f), () => void watchers.delete(f)),
    () => prompt !== null,
  );

/** Shows the browser's install dialog; false when there is no offer to show (already installed, or a browser without one). */
export async function install(): Promise<boolean> {
  if (!prompt) return false;
  const p = prompt;
  await p.prompt();
  const { outcome } = await p.userChoice;
  prompt = null;
  tell();
  return outcome === 'accepted';
}
