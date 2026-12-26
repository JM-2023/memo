import { Component, type ComponentType, lazy, type ReactNode, Suspense } from "react";

/**
 * A dialog in a chunk of its own. Once that chunk is here, the dialog renders
 * in the very commit that opens it. A plain lazy() can't: it waits a promise's
 * turn even for a loaded module, which shows the fallback, and React then
 * holds the content back for up to 300ms so a fallback never flashes — a
 * press on Statistics did nothing for that long. A thenable that answers at
 * once is resolved before lazy() looks, so nothing suspends.
 */
function lazyDialog<Module, Props>(load: () => Promise<Module>, pick: (module: Module) => ComponentType<Props>) {
  let loaded: Module | null = null;
  const fetch = () =>
    load().then((module) => {
      loaded = module;
      return module;
    });
  const Dialog = lazy(() => {
    if (loaded === null) return fetch().then((module) => ({ default: pick(module) }));
    const ready = { default: pick(loaded) };
    return { then: (resolve: (module: typeof ready) => void) => resolve(ready) } as unknown as Promise<typeof ready>;
  });
  return { fetch, Dialog };
}

/* Dialogs opened on demand ship as their own chunks, fetched in idle time
   after start-up so opening one stays instant. */
const share = lazyDialog(() => import("./ShareDialog"), (module) => module.ShareDialog);
const stats = lazyDialog(() => import("./StatsModal"), (module) => module.StatsModal);
const settings = lazyDialog(() => import("./settings/SettingsDialog"), (module) => module.SettingsDialog);

export const lazyLoaders = { share: share.fetch, stats: stats.fetch, settings: settings.fetch };
export const ShareDialog = share.Dialog;
export const StatsModal = stats.Dialog;
export const SettingsDialog = settings.Dialog;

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
