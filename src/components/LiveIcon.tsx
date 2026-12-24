import { useLayoutEffect, useRef } from "react";
import { useLatest } from "../hooks/useLatest";
import { mountLiveIcon, type LiveIconHandle, type LiveOn } from "../lib/liveIcon";
import type { LiveIconName } from "../lib/liveIconArt";

/** The hue a subject keeps wherever it appears — see [data-hue] in app.css. */
export type Hue = "leaf" | "amber" | "violet" | "sky" | "indigo" | "cyan" | "coral" | "rose";

/** A live icon and its subject's hue, for the lists that share one between places. */
export interface LiveMark {
  live: LiveIconName;
  hue: Hue;
}

interface LiveIconProps {
  name: LiveIconName;
  /** Filled, or an outline: whether the choice it marks is the current one, or
      "pointed" on a row that is no choice, to fill while that row is pointed at. */
  on: LiveOn;
  /** Side of the canvas in CSS px. The art fills 18 to 19 of its 24 units, a
      lucide icon 20: one size up from the lucide icon it stands in for. */
  size?: number;
}

/**
 * An icon for a subject, drawn on a canvas in the subject's hue
 * (lib/liveIcon.ts): an outline that fills from its centre when its choice
 * becomes the current one, with one short gesture as a mouse arrives on its
 * control. What is done to a memo keeps its lucide icon. Decorative: the
 * control carries the name and the state.
 */
export function LiveIcon({ name, on, size = 18 }: LiveIconProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<LiveIconHandle | null>(null);
  const onRef = useLatest(on);

  // Before paint, so an icon is never a blank frame.
  useLayoutEffect(() => {
    const handle = canvasRef.current ? mountLiveIcon(canvasRef.current, name, size, onRef.current) : null;
    handleRef.current = handle;
    return () => {
      handleRef.current = null;
      handle?.destroy();
    };
  }, [name, size]);

  useLayoutEffect(() => handleRef.current?.setOn(on), [on]);

  return <canvas ref={canvasRef} className="live-icon" data-icon={name} style={{ width: size, height: size }} aria-hidden="true" />;
}
