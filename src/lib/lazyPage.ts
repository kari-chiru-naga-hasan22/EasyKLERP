import React from "react";

const RELOAD_KEY = "easyklerp_reloaded_for_update";
const RELOAD_PAUSE_MS = 60_000;

/**
 * After a new version is published, an open tab still asks for the old page files, which are gone.
 * One reload fetches the new version. It is not repeated within a minute, so it can never loop.
 */
function reloadForNewVersion(error: unknown): Promise<never> {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (navigator.onLine !== false && Date.now() - last > RELOAD_PAUSE_MS) {
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      window.location.reload();
      return new Promise<never>(() => {});
    }
  } catch {
    // Without session storage a reload could loop, so show the error instead
  }
  return Promise.reject(error);
}

/** A page that is downloaded the first time it is opened. `preload` fetches it ahead of time. */
export function lazyPage<P extends object>(load: () => Promise<React.ComponentType<P>>) {
  const Page = React.lazy(() =>
    load()
      .catch(reloadForNewVersion)
      .then((component) => ({ default: component }))
  );
  return Object.assign(Page, {
    preload: () => {
      load().catch(() => {});
    },
  });
}
