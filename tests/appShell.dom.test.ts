// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_WORKER_URL } from "../demo/shared";
import { dropForeignWorker, keepAppShell, registerAppShell } from "../src/lib/appShell";
import { startDemoSandbox } from "../src/lib/demo";
import { KEEP_SHELL_MESSAGE, SHELL_WORKER_URL } from "../sw/shared";

function worker(path: string) {
  return { scriptURL: new URL(path, location.origin).href, postMessage: vi.fn() };
}

type Worker = ReturnType<typeof worker>;

/** One scope, one registration, as every page of the origin sees it. */
function serviceWorkers(controller: Worker | null) {
  const unregister = vi.fn(async () => true);
  const registration = {
    get active() {
      return container.active;
    },
    unregister
  };
  const container = Object.assign(new EventTarget(), {
    controller,
    active: controller,
    unregister,
    register: vi.fn(async (_url: string, _options?: RegistrationOptions) => registration),
    getRegistration: async () => (container.active ? registration : undefined),
    ready: Promise.resolve(registration)
  });
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
  return container;
}

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  Reflect.deleteProperty(navigator, "serviceWorker");
});

describe("the app and the public demo on one origin", () => {
  it("removes the demo's worker before the app asks for anything, once", async () => {
    const container = serviceWorkers(worker(DEMO_WORKER_URL));
    await expect(dropForeignWorker()).resolves.toBe(true);
    expect(container.unregister).toHaveBeenCalledOnce();
    // Still there after the reload: run anyway rather than reload for ever.
    await expect(dropForeignWorker()).resolves.toBe(false);
    expect(container.unregister).toHaveBeenCalledOnce();

    container.controller = null;
    await expect(dropForeignWorker()).resolves.toBe(false);
    container.controller = worker(DEMO_WORKER_URL);
    await expect(dropForeignWorker()).resolves.toBe(true);
  });

  it("leaves its own worker, and a page without one, alone", async () => {
    const container = serviceWorkers(worker(SHELL_WORKER_URL));
    await expect(dropForeignWorker()).resolves.toBe(false);
    container.controller = null;
    await expect(dropForeignWorker()).resolves.toBe(false);
    expect(container.unregister).not.toHaveBeenCalled();
    Reflect.deleteProperty(navigator, "serviceWorker");
    await expect(dropForeignWorker()).resolves.toBe(false);
  });

  it("does not take the app's worker for the demo's: the demo waits until its own answers", async () => {
    const container = serviceWorkers(worker(SHELL_WORKER_URL));
    const started = vi.fn();
    const starting = startDemoSandbox().then(started);
    await vi.waitFor(() => expect(container.register).toHaveBeenCalledWith(DEMO_WORKER_URL, { scope: "/" }));
    await new Promise((resolve) => setTimeout(resolve));
    expect(started).not.toHaveBeenCalled();
    container.controller = worker(DEMO_WORKER_URL);
    container.dispatchEvent(new Event("controllerchange"));
    await starting;
    await startDemoSandbox();
  });
});

describe("the app's worker", () => {
  it("is registered past the HTTP cache and asked for a whole copy", async () => {
    const container = serviceWorkers(null);
    container.register.mockImplementation(async () => {
      container.active = worker(SHELL_WORKER_URL);
      return undefined as never;
    });
    registerAppShell();
    await vi.waitFor(() => expect(container.active?.postMessage).toHaveBeenCalledWith(KEEP_SHELL_MESSAGE));
    expect(container.register).toHaveBeenCalledWith(SHELL_WORKER_URL, { updateViaCache: "none" });
  });

  it("costs nothing where there is none, it is refused, or it is another's", async () => {
    registerAppShell();
    await expect(keepAppShell()).resolves.toBeUndefined();

    const container = serviceWorkers(null);
    container.register.mockRejectedValue(new DOMException("denied", "SecurityError"));
    registerAppShell();
    await expect(keepAppShell()).resolves.toBeUndefined();

    container.active = worker(DEMO_WORKER_URL);
    await keepAppShell();
    expect(container.active.postMessage).not.toHaveBeenCalled();
  });
});
