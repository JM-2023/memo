import { Component, lazy, type ReactNode, Suspense } from "react";

/** Stable per-App action surface — what keeps FeedItem memoization honest. */
/* Dialogs opened on demand ship as their own chunks, fetched in idle time
   after start-up so opening one stays instant. */
export const lazyLoaders = {
  share: () => import("./ShareDialog"),
  stats: () => import("./StatsModal"),
  settings: () => import("./settings/SettingsDialog")
};
export const ShareDialog = lazy(() => lazyLoaders.share().then((module) => ({ default: module.ShareDialog })));
export const StatsModal = lazy(() => lazyLoaders.stats().then((module) => ({ default: module.StatsModal })));
export const SettingsDialog = lazy(() => lazyLoaders.settings().then((module) => ({ default: module.SettingsDialog })));

export function prefetchLazyDialogs(): () => void {
  const run = () => {
    for (const load of Object.values(lazyLoaders)) void load().catch(() => undefined);
  };
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: 5_000 });
    return () => window.cancelIdleCallback(id);
  }
  const timer = window.setTimeout(run, 2_000);
  return () => window.clearTimeout(timer);
}

/** Suspense for one lazy dialog, plus a catch for a chunk that failed to
    load (offline, or a deploy replaced it): the dialog stays closed and
    onFail says so, instead of the error unmounting the app. */
export class LazyDialog extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : <Suspense fallback={null}>{this.props.children}</Suspense>;
  }
}
