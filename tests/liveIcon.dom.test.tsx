// @vitest-environment jsdom

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorActions } from "../src/components/EditorActions";
import { LiveIcon } from "../src/components/LiveIcon";
import { TipProvider } from "../src/components/Tip";
import { captureChrome } from "../src/lib/chromeMotion";
import { LanguageProvider } from "../src/lib/i18n";
import type { LiveOn } from "../src/lib/liveIcon";
import { LIVE_ICON_ART } from "../src/lib/liveIconArt";

/** Records what a frame draws: the colour, the fill's disc, and how the art was turned. */
class FakeContext {
  fillStyle = "";
  strokeStyle = "";
  frames = 0;
  color = "";
  disc = 0;
  moved = false;
  /** Strongest fill laid down short of full: the wash of an icon at rest. */
  wash = 0;
  globalAlpha = 1;
  lineWidth = 0;
  setTransform() {}
  getTransform() {
    return {};
  }
  clearRect() {
    this.frames += 1;
    this.disc = 0;
    this.moved = false;
    this.wash = 0;
  }
  arc(_x: number, _y: number, radius: number) {
    this.disc = radius;
    this.color = this.fillStyle;
  }
  translate() {
    this.moved = true;
  }
  drawImage = vi.fn();
  save() {}
  restore() {}
  clip() {}
  fill() {
    if (this.globalAlpha < 1) this.wash = Math.max(this.wash, this.globalAlpha);
  }
  stroke() {
    this.color = this.strokeStyle;
  }
  beginPath() {}
  rotate() {}
  scale() {}
  setLineDash() {}
}

const contexts = new Map<HTMLCanvasElement, FakeContext>();
let now = 0;
let queue: FrameRequestCallback[] = [];
let reduced = false;

/** Run animation frames 16ms apart until `ms` have passed or nothing is asking for one. */
function advance(ms: number): void {
  act(() => {
    const end = now + ms;
    while (now < end) {
      now += 16;
      const due = queue;
      queue = [];
      due.forEach((callback) => callback(now));
    }
  });
}

/** A pointer event with the kind of pointer jsdom leaves out. */
const pointer = (type: string, pointerType: string) => Object.assign(new MouseEvent(type), { pointerType });

function Host({ on, name = "trash" }: { on: LiveOn; name?: "trash" | "inbox" }) {
  return (
    <button type="button">
      <LiveIcon name={name} on={on} />
    </button>
  );
}

const contextOf = (root: ParentNode) => contexts.get(root.querySelector("canvas")!)!;

beforeEach(() => {
  now = 0;
  queue = [];
  reduced = false;
  contexts.clear();
  vi.stubGlobal("Path2D", class { addPath() {} });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") && reduced, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => queue.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => { queue = []; });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    let context = contexts.get(this);
    if (!context) contexts.set(this, (context = new FakeContext()));
    return context as never;
  });
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("data-theme");
  vi.unstubAllGlobals();
});

describe("live icons", () => {
  it("is painted before the first frame, in the look of its state", () => {
    const off = render(<Host on={false} />);
    expect(contextOf(off.container)).toMatchObject({ frames: 1, disc: 0 });
    const on = render(<Host on />);
    expect(contextOf(on.container).disc).toBeCloseTo(17.5);
    expect(queue).toHaveLength(0);
    // The stylesheet's cue for the solid shade of the hue.
    expect(off.container.querySelector("canvas")!.hasAttribute("data-on")).toBe(false);
    expect(on.container.querySelector("canvas")!.hasAttribute("data-on")).toBe(true);
  });

  it("rests on a pale wash of its own colour", () => {
    const view = render(<Host on={false} />);
    expect(contextOf(view.container).wash).toBeGreaterThan(0);
    expect(contextOf(view.container).wash).toBeLessThan(0.3);
  });

  it("with no choice to mark, fills for as long as its row is pointed at", () => {
    const view = render(<Host on="pointed" />);
    const context = contextOf(view.container);
    const button = view.container.querySelector("button")!;
    const canvas = view.container.querySelector("canvas")!;
    expect(context.disc).toBe(0);
    // A finger too: the press is all the pointing a phone has.
    for (const kind of ["mouse", "touch"]) {
      fireEvent(button, pointer("pointerenter", kind));
      advance(1500);
      expect(context.disc).toBeCloseTo(17.5);
      expect(canvas.hasAttribute("data-on")).toBe(true);
      fireEvent(button, pointer("pointerleave", kind));
      advance(1500);
      expect(context.disc).toBe(0);
      expect(canvas.hasAttribute("data-on")).toBe(false);
      expect(queue).toHaveLength(0);
    }
  });

  it("answers for a menu row that is not itself a button", () => {
    const view = render(
      <div className="action-menu__row">
        <LiveIcon name="contrast" on="pointed" />
      </div>
    );
    fireEvent(view.container.querySelector(".action-menu__row")!, pointer("pointerenter", "mouse"));
    advance(1500);
    expect(contextOf(view.container).disc).toBeCloseTo(17.5);
  });

  it("keeps still over a disabled control", () => {
    const view = render(<Host on={false} />);
    const button = view.container.querySelector("button")!;
    button.disabled = true;
    button.dispatchEvent(pointer("pointerenter", "mouse"));
    advance(200);
    expect(contextOf(view.container).moved).toBe(false);
  });

  it("fills from the centre when its choice becomes current, then rests", () => {
    const view = render(<Host on={false} />);
    const context = contextOf(view.container);
    view.rerender(<Host on />);
    advance(80);
    expect(context.disc).toBeGreaterThan(0);
    expect(context.disc).toBeLessThan(17.5);
    advance(1500);
    expect(context.disc).toBeCloseTo(17.5);
    expect(queue).toHaveLength(0);
  });

  it("switches at once under reduced motion, and never gestures", () => {
    reduced = true;
    const view = render(<Host on={false} />);
    const context = contextOf(view.container);
    view.rerender(<Host on />);
    advance(16);
    expect(context.disc).toBeCloseTo(17.5);
    fireEvent(view.container.querySelector("button")!, pointer("pointerenter", "mouse"));
    advance(100);
    expect(context.moved).toBe(false);
  });

  it("plays its gesture once for a mouse, not for a finger", () => {
    const view = render(<Host on={false} />);
    const context = contextOf(view.container);
    const button = view.container.querySelector("button")!;
    const enter = (pointerType: string) => fireEvent(button, pointer("pointerenter", pointerType));
    enter("touch");
    advance(200);
    expect(context.moved).toBe(false);
    enter("mouse");
    advance(200);
    expect(context.moved).toBe(true);
    advance(1000);
    expect(context.moved).toBe(false);
    expect(queue).toHaveLength(0);
  });

  it("repaints with a theme flip, and stops listening once it is gone", async () => {
    const view = render(<Host on />);
    const context = contextOf(view.container);
    view.container.querySelector("canvas")!.style.color = "rgb(1, 2, 3)";
    document.documentElement.setAttribute("data-theme", "dark");
    await act(async () => {});
    expect(context.color).toBe("rgb(1, 2, 3)");
    const frames = context.frames;
    view.unmount();
    document.documentElement.setAttribute("data-theme", "light");
    await act(async () => {});
    expect(context.frames).toBe(frames);
  });

  it("only points a gesture at parts its art has", () => {
    for (const [name, { parts, moves }] of Object.entries(LIVE_ICON_ART)) {
      for (const [part] of moves) expect(part === -1 || part in parts, name).toBe(true);
    }
  });

  it("Send's plane is full while there is something to send, and until it has flown", () => {
    const actions = (canSubmit: boolean, clears: number) => (
      <LanguageProvider>
        <TipProvider>
          <EditorActions
            mode="create"
            preparing={false}
            sending={false}
            locked={false}
            showStopButton={false}
            spinnerShown={false}
            canSubmit={canSubmit}
            canQueue={false}
            uploadPercent={null}
            showCounter={false}
            overLimit={false}
            effectiveContentLength={0}
            countId="count"
            clears={clears}
            hasCancel={false}
            onCancel={() => {}}
            onStop={() => {}}
            onSubmit={() => {}}
          />
        </TipProvider>
      </LanguageProvider>
    );
    const view = render(actions(false, 0));
    const plane = view.container.querySelector("canvas")!;
    expect(plane.hasAttribute("data-on")).toBe(false);
    view.rerender(actions(true, 0));
    expect(plane.hasAttribute("data-on")).toBe(true);
    // Sent: the field is empty again, but the plane that leaves is the full one.
    view.rerender(actions(false, 1));
    expect(plane.hasAttribute("data-on")).toBe(true);
    const ended = new Event("webkitAnimationEnd", { bubbles: true });
    act(() => void plane.parentElement!.dispatchEvent(ended));
    expect(plane.isConnected).toBe(true);
    expect(plane.hasAttribute("data-on")).toBe(false);
  });

  it("leaves with its ink: a chrome part's parting copy has the canvas painted", () => {
    const root = document.createElement("div");
    root.innerHTML = '<div class="breadcrumb"><span class="filter-chip" data-motion="facet-chip-hasImage"><canvas width="30" height="30"></canvas></span></div>';
    document.body.appendChild(root);
    const chip = root.querySelector<HTMLElement>(".filter-chip")!;
    chip.getBoundingClientRect = () => new DOMRect(10, 10, 80, 28);
    const shot = captureChrome(root, { owns: () => false }).shots.get("facet-chip-hasImage");
    const copy = shot?.copy.querySelector("canvas");
    expect(copy).toBeTruthy();
    expect(contexts.get(copy!)?.drawImage).toHaveBeenCalledWith(chip.querySelector("canvas"), 0, 0);
    root.remove();
  });
});
