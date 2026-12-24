// @vitest-environment jsdom

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveIcon } from "../src/components/LiveIcon";
import { captureChrome } from "../src/lib/chromeMotion";
import { LIVE_ICON_ART } from "../src/lib/liveIconArt";

/** Records what a frame draws: the colour, the fill's disc, and how the art was turned. */
class FakeContext {
  fillStyle = "";
  strokeStyle = "";
  frames = 0;
  color = "";
  disc = 0;
  moved = false;
  lineWidth = 0;
  setTransform() {}
  getTransform() {
    return {};
  }
  clearRect() {
    this.frames += 1;
    this.disc = 0;
    this.moved = false;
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
  fill() {}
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

function Host({ on, name = "trash" }: { on: boolean; name?: "trash" | "inbox" }) {
  return (
    <button type="button" aria-pressed={on}>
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
    fireEvent(view.container.querySelector("button")!, new MouseEvent("pointerenter"));
    advance(100);
    expect(context.moved).toBe(false);
  });

  it("plays its gesture once for a mouse, not for a finger", () => {
    const view = render(<Host on={false} />);
    const context = contextOf(view.container);
    const button = view.container.querySelector("button")!;
    const enter = (pointerType: string) => fireEvent(button, Object.assign(new MouseEvent("pointerenter"), { pointerType }));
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
