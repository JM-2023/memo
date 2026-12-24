import { LIVE_ICON_ART, type IconMove, type IconPart, type LiveIconName } from "./liveIconArt";

/**
 * Live icons: small canvases that stand for a subject — a place in the
 * sidebar, a theme, a filter, a row of the account menu. After the Soft Glass
 * kit's own.
 *
 *  - Off, an icon is an outline around a pale wash of itself. On, it is
 *    filled: a disc grows from the centre on a spring and the shape fills
 *    inside it, its detail lines left as cut-outs. Turning off runs the same
 *    thing backwards.
 *  - On is the current choice. Where there is no choice to mark (a menu row
 *    that opens something), it is "pointed": filled while a pointer or the
 *    keyboard is on its row.
 *  - A mouse over its control plays the icon's one gesture and lifts it 6%.
 *    Touch and pen don't: there the press is the choice, and the fill answers.
 *  - It is painted in the canvas's own CSS `color`, and carries data-on while
 *    filled, so hue and theme stay the stylesheet's business.
 *
 * Reduced motion switches between the two looks at once, with no gesture.
 * The frame loop runs only while something is still moving.
 */

/** Spring of the fill (mass 1): one small overshoot, settled in about half a second. */
const STIFFNESS = 170;
const DAMPING = 19;
const STEP_MS = 4;
const GESTURE_MS = 620;
const LIFT = 0.06;
/** How long the paint follows the CSS colour after something may have changed it: past --t-slow. */
const COLOR_EASE_MS = 320;
/** The disc that covers the whole 24 grid from its centre. */
const FULL_DISC = 17.5;
/** Width of the outline at rest; half of it falls outside the shape and is clipped off. */
const OUTLINE = 3.6;
/** How strong the wash inside the outline is. */
const WASH = 0.17;
/** How much of a facet's fill is taken away. */
const SHADE = 0.45;

/** Whether an icon is filled: a choice's state, or "pointed" for as long as its row is pointed at. */
export type LiveOn = boolean | "pointed";

export interface LiveIconHandle {
  setOn(on: LiveOn): void;
  destroy(): void;
}

const paths = new Map<string, Path2D>();
function pathOf(d: string): Path2D {
  let path = paths.get(d);
  if (!path) paths.set(d, (path = new Path2D(d)));
  return path;
}

const lengths = new Map<string, number>();
function lengthOf(d: string): number {
  let length = lengths.get(d);
  if (length === undefined) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    lengths.set(d, (length = path.getTotalLength() || 60));
  }
  return length;
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const RAD = Math.PI / 180;

/** Pose the context for one move at time t (0–1), or say how much of a line is drawn. */
function applyMove(ctx: CanvasRenderingContext2D, move: IconMove, t: number): number {
  const [, kind, amount, ox = 0, oy = 0, from = 0, to = 1] = move;
  const u = Math.min(1, Math.max(0, (t - from) / (to - from)));
  const bump = Math.sin(Math.PI * u);
  if (kind === "d") return easeInOut(u);
  if (kind === "x") ctx.translate(amount * bump, 0);
  else if (kind === "y") ctx.translate(0, amount * bump);
  else {
    ctx.translate(ox, oy);
    if (kind === "r") ctx.rotate(amount * RAD * Math.sin(3 * Math.PI * u) * (1 - u));
    else if (kind === "q") ctx.rotate(amount * RAD * bump);
    else if (kind === "R") ctx.rotate(amount * RAD * easeInOut(u));
    else if (kind === "s") ctx.scale(1 + amount * bump, 1 + amount * bump);
    else ctx.scale(1 + amount * bump, 1);
    ctx.translate(-ox, -oy);
  }
  return 1;
}

/* What every icon follows together: the theme, and the pixel ratio (a zoom, or
   a window dragged to another screen). Listened to once, while any icon is up. */
const mounted = new Set<() => void>();
let stopWatching: (() => void) | null = null;

function watch(repaint: () => void): () => void {
  mounted.add(repaint);
  stopWatching ??= startWatching();
  return () => {
    mounted.delete(repaint);
    if (mounted.size > 0) return;
    stopWatching?.();
    stopWatching = null;
  };
}

function startWatching(): () => void {
  const repaintAll = () => mounted.forEach((repaint) => repaint());
  const theme = new MutationObserver(repaintAll);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  // A resolution query only says "no longer this ratio": ask anew each time.
  let ratio: MediaQueryList | null = null;
  const armRatio = () => {
    ratio?.removeEventListener("change", onRatio);
    ratio = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    ratio.addEventListener("change", onRatio);
  };
  const onRatio = () => {
    armRatio();
    repaintAll();
  };
  if (typeof window.matchMedia === "function") armRatio();
  return () => {
    theme.disconnect();
    ratio?.removeEventListener("change", onRatio);
  };
}

/** Bring a canvas `size` CSS px wide to life; null where there is no canvas to draw on. */
export function mountLiveIcon(canvas: HTMLCanvasElement, name: LiveIconName, size: number, startOn: LiveOn): LiveIconHandle | null {
  if (typeof Path2D === "undefined") return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const { parts, moves } = LIVE_ICON_ART[name];
  const host = canvas.closest("button, a, .action-menu__row");

  let on = startOn;
  let hovered = false;
  let focused = false;
  let to = startOn === true ? 1 : 0;
  let fill = to;
  let speed = 0;
  let liftTo = 0;
  let lift = 0;
  let gesture: number | null = null;
  let gestureAt = 0;
  let followUntil = 0;
  let raf = 0;
  let last = 0;

  /** Stand part i where the gesture has it; returns how much of a line is drawn. */
  function pose(i: number): number {
    let drawn = 1;
    if (gesture === null) return drawn;
    for (const move of moves) {
      if (move[0] !== i && move[0] !== -1) continue;
      const share = applyMove(ctx!, move, gesture);
      if (move[1] === "d") drawn = share;
    }
    return drawn;
  }

  function each(draw: (part: IconPart, path: Path2D, drawn: number) => void): void {
    parts.forEach((part, i) => {
      ctx!.save();
      const drawn = pose(i);
      draw(part, pathOf(part[1]), drawn);
      ctx!.restore();
    });
  }

  function line(part: IconPart, path: Path2D, width: number, drawn = 1): void {
    if (drawn < 1) {
      const length = lengthOf(part[1]);
      ctx!.setLineDash([Math.max(0.001, length * drawn), length]);
    }
    ctx!.lineWidth = width;
    ctx!.stroke(path);
    ctx!.setLineDash([]);
  }

  /** Every filled shape as one silhouette, where this frame has it. */
  function silhouette(): Path2D | null {
    const body = new Path2D();
    const base = ctx!.getTransform();
    let some = false;
    parts.forEach((part, i) => {
      if (part[0] !== "f") return;
      ctx!.setTransform(1, 0, 0, 1, 0, 0);
      pose(i);
      body.addPath(pathOf(part[1]), ctx!.getTransform());
      some = true;
    });
    ctx!.setTransform(base);
    return some ? body : null;
  }

  function paint(): void {
    const px = Math.max(1, Math.round(size * (window.devicePixelRatio || 1)));
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    const scale = (px / 24) * (1 + LIFT * lift);
    const inset = (px - 24 * scale) / 2;
    ctx!.setTransform(1, 0, 0, 1, 0, 0);
    ctx!.clearRect(0, 0, px, px);
    ctx!.setTransform(scale, 0, 0, scale, inset, inset);
    ctx!.fillStyle = ctx!.strokeStyle = getComputedStyle(canvas).color;
    ctx!.lineCap = ctx!.lineJoin = "round";
    const body = silhouette();

    // Off: the shape's outline, drawn just inside its edge, its details, and
    // the wash they stand on.
    if (body) {
      ctx!.globalAlpha = WASH;
      ctx!.fill(body);
      ctx!.globalAlpha = 1;
    }
    each((part, path) => {
      if (part[0] !== "f") return;
      if ((part[2] ?? 0) >= 1.4) line(part, path, part[2]!);
      else {
        ctx!.clip(path, "evenodd");
        line(part, path, OUTLINE);
      }
    });
    ctx!.save();
    if (body) ctx!.clip(body);
    each((part, path, drawn) => {
      if (part[0] === "k") line(part, path, part[2] ?? 1.8, drawn);
      else if (part[0] === "kf") ctx!.fill(path);
    });
    ctx!.restore();
    each((part, path, drawn) => {
      if (part[0] === "s") line(part, path, part[2] ?? 1.8, drawn);
    });

    // On: the same shape filled, inside the disc that grows from the centre.
    if (fill <= 0.004) return;
    ctx!.save();
    ctx!.beginPath();
    ctx!.arc(12, 12, FULL_DISC * fill, 0, 2 * Math.PI);
    ctx!.clip();
    each((part, path) => {
      if (part[0] !== "f") return;
      ctx!.fill(path, "evenodd");
      if (part[2]) line(part, path, part[2]);
    });
    ctx!.globalCompositeOperation = "destination-out";
    ctx!.globalAlpha = SHADE;
    each((part, path) => {
      if (part[0] === "h") ctx!.fill(path);
    });
    ctx!.globalAlpha = 1;
    each((part, path, drawn) => {
      if (part[0] === "k") line(part, path, part[2] ?? 1.8, drawn);
      else if (part[0] === "kf") ctx!.fill(path);
    });
    ctx!.globalCompositeOperation = "source-over";
    each((part, path, drawn) => {
      if (part[0] === "s") line(part, path, part[2] ?? 1.8, drawn);
    });
    ctx!.restore();
  }

  function frame(now: number): void {
    raf = 0;
    const dt = Math.min(64, Math.max(0, now - last));
    last = now;
    for (let t = 0; t < dt; t += STEP_MS) {
      speed += (STIFFNESS * (to - fill) - DAMPING * speed) * (STEP_MS / 1000);
      fill += speed * (STEP_MS / 1000);
    }
    lift += (liftTo - lift) * Math.min(1, dt / 90);
    if (gesture !== null) {
      gesture = Math.max(0, now - gestureAt) / GESTURE_MS;
      if (gesture >= 1) gesture = null;
    }
    const moving = Math.abs(to - fill) > 0.002 || Math.abs(speed) > 0.02 || Math.abs(liftTo - lift) > 0.01 || gesture !== null;
    if (!moving) {
      fill = to;
      speed = 0;
      lift = liftTo;
    }
    paint();
    if (moving || now < followUntil) raf = requestAnimationFrame(frame);
  }

  function run(): void {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  /** Keep painting while the canvas's CSS colour eases to a new value. */
  function follow(): void {
    followUntil = performance.now() + COLOR_EASE_MS;
    run();
  }

  /** Head for the look of the state as it now is. */
  function settle(): void {
    const next = on === true || (on === "pointed" && (hovered || focused)) ? 1 : 0;
    if (next === to) return;
    to = next;
    canvas.toggleAttribute("data-on", to === 1);
    if (reducedMotion()) {
      fill = to;
      speed = 0;
    }
    follow();
  }

  function onEnter(event: Event): void {
    hovered = true;
    if ((event as PointerEvent).pointerType === "mouse" && !host!.matches(":disabled") && !reducedMotion()) {
      liftTo = 1;
      if (gesture === null) {
        gesture = 0;
        gestureAt = performance.now();
      }
      run();
    }
    settle();
  }
  function onLeave(): void {
    hovered = false;
    liftTo = 0;
    run();
    settle();
  }
  function onFocus(): void {
    // A click focuses too, and a menu moves focus along with the pointer.
    focused = host!.matches(":focus-visible");
    settle();
  }
  function onBlur(): void {
    focused = false;
    settle();
  }

  host?.addEventListener("pointerenter", onEnter);
  host?.addEventListener("pointerleave", onLeave);
  host?.addEventListener("pointercancel", onLeave);
  host?.addEventListener("focus", onFocus);
  host?.addEventListener("blur", onBlur);
  // Any rule that eases an icon's colour announces itself with a transition.
  canvas.addEventListener("transitionrun", follow);
  canvas.toggleAttribute("data-on", to === 1);
  // Painted in the same task as a theme flip, which is one frame for everything.
  const unwatch = watch(paint);
  paint();

  return {
    setOn(next) {
      on = next;
      settle();
    },
    destroy() {
      cancelAnimationFrame(raf);
      raf = 0;
      host?.removeEventListener("pointerenter", onEnter);
      host?.removeEventListener("pointerleave", onLeave);
      host?.removeEventListener("pointercancel", onLeave);
      host?.removeEventListener("focus", onFocus);
      host?.removeEventListener("blur", onBlur);
      canvas.removeEventListener("transitionrun", follow);
      unwatch();
    }
  };
}
