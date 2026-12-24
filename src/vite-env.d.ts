/// <reference types="vite/client" />

/**
 * Same-origin base path of the copied onnxruntime WASM runtime, stamped with
 * the installed onnxruntime-web version by vite.config.ts so a dependency
 * bump can never pair cached stale WASM with newer JS.
 */
declare const __ORT_WASM_BASE__: string;

interface ImportMetaEnv {
  /** "1" in the public demo build (npm run build:demo): the API runs in a service worker. */
  readonly VITE_DEMO?: string;
  /** "0" for a build that takes the app-shell worker off every device (sw/retire.ts). */
  readonly VITE_OFFLINE?: string;
}
