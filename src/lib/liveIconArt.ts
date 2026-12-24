/**
 * The live icons' drawings: parts on a 24 grid, after the Soft Glass kit's
 * set (inbox … bookmark are its own; monitor and todo are drawn in the same
 * hand). lib/liveIcon.ts paints them.
 *
 * A part is [type, path, width]:
 *   f   a filled shape — outlined at rest, filled when the icon is on. A
 *       width rounds its corners with a stroke of that width; from 1.4 up
 *       that stroke is the outline too (for a shape too slim to hold one
 *       inside its edge, like the star).
 *   s   a line, `width` wide
 *   k   a line cut out of the fill (at rest, a line drawn inside the shape)
 *   kf  a shape cut out of the fill
 *
 * A move is one part's share of the hover gesture:
 *   [part (-1 for all), kind, amount, originX, originY, from, to]
 * with from/to as fractions of the gesture's time. Kinds: x y nudge and
 * return · r swing and settle · q tilt and return · R turn and stay (only
 * for shapes that look the same turned) · s sx swell and return · d draw the
 * line from nothing.
 */
export type IconPart = readonly [type: "f" | "s" | "k" | "kf", path: string, width?: number];
export type IconMove = readonly [
  part: number,
  kind: "x" | "y" | "r" | "q" | "R" | "s" | "sx" | "d",
  amount: number,
  originX?: number,
  originY?: number,
  from?: number,
  to?: number
];

export interface IconArt {
  parts: readonly IconPart[];
  moves: readonly IconMove[];
}

export type LiveIconName = "inbox" | "sparkle" | "trash" | "monitor" | "sun" | "moon" | "tag" | "image" | "link" | "todo" | "bookmark";

export const LIVE_ICON_ART: Record<LiveIconName, IconArt> = {
  // The tray's lip dips, as if something landed in it.
  inbox: {
    parts: [
      ["f", "M5.6 4.5h12.8l3.1 8.5v4.3a2.7 2.7 0 0 1-2.7 2.7H5.2a2.7 2.7 0 0 1-2.7-2.7V13z", 1],
      ["k", "M2.8 13.3h5l1.3 2.5h5.8l1.3-2.5h5", 1.7]
    ],
    moves: [[1, "y", 1.3]]
  },
  // The star turns a quarter while the small one twinkles.
  sparkle: {
    parts: [
      ["f", "M11 5.5c.7 5 2.5 6.8 7.5 7.5-5 .7-6.8 2.5-7.5 7.5-.7-5-2.5-6.8-7.5-7.5 5-.7 6.8-2.5 7.5-7.5z", 1.7],
      ["f", "M18.3 2.8c.3 1.9.9 2.5 2.8 2.8-1.9.3-2.5.9-2.8 2.8-.3-1.9-.9-2.5-2.8-2.8 1.9-.3 2.5-.9 2.8-2.8z", 0.8]
    ],
    moves: [
      [0, "R", 90, 11, 13],
      [1, "s", 0.45, 18.3, 5.6, 0.3, 0.95]
    ]
  },
  // The lid tips open and shuts.
  trash: {
    parts: [
      ["f", "M6.3 8.2h11.4l-.8 10.3a2.7 2.7 0 0 1-2.7 2.5H9.8a2.7 2.7 0 0 1-2.7-2.5z"],
      ["s", "M4.5 5.8h15M9.5 5.6V4.7c0-.7.6-1.2 1.3-1.2h2.4c.7 0 1.3.5 1.3 1.2v.9", 2.1],
      ["k", "M10.2 11.6v5.4M13.8 11.6v5.4", 1.6]
    ],
    moves: [[1, "q", -15, 4.5, 5.8]]
  },
  // The screen lifts off its stand and settles back.
  monitor: {
    parts: [
      ["f", "M5.8 3.8h12.4a2.8 2.8 0 0 1 2.8 2.8v7.2a2.8 2.8 0 0 1-2.8 2.8H5.8a2.8 2.8 0 0 1-2.8-2.8V6.6a2.8 2.8 0 0 1 2.8-2.8z"],
      ["s", "M12 17v3.2M8.3 20.4h7.4", 2]
    ],
    moves: [[0, "y", -1.3]]
  },
  sun: {
    parts: [
      ["f", "M7.6 12a4.4 4.4 0 1 0 8.8 0a4.4 4.4 0 1 0 -8.8 0z"],
      ["s", "M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4", 2.1]
    ],
    moves: [
      [1, "R", 45, 12, 12],
      [0, "s", 0.14, 12, 12]
    ]
  },
  moon: {
    parts: [["f", "M19.6 14.8A8.3 8.3 0 0 1 9.2 4.4a8.3 8.3 0 1 0 10.4 10.4z", 1.2]],
    moves: [[-1, "r", 14, 12, 12]]
  },
  tag: {
    parts: [
      ["f", "M3.5 5.5a2 2 0 0 1 2-2h6.2c.5 0 1 .2 1.4.6l7.3 7.3a2 2 0 0 1 0 2.8l-6.2 6.2a2 2 0 0 1-2.8 0L4.1 13.1a2 2 0 0 1-.6-1.4z"],
      ["kf", "M6.4 8a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0z"]
    ],
    moves: [[-1, "r", 12, 8, 8]]
  },
  // The sun rises and the hills are drawn under it.
  image: {
    parts: [
      ["f", "M6.4 4.5h11.2a3.4 3.4 0 0 1 3.4 3.4v8.2a3.4 3.4 0 0 1 -3.4 3.4h-11.2a3.4 3.4 0 0 1 -3.4 -3.4v-8.2a3.4 3.4 0 0 1 3.4 -3.4z"],
      ["kf", "M6.5 9.2a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0z"],
      ["k", "M5.8 16.8l3.9-4 2.9 2.9 2.2-2.2 3.4 3.3", 1.7]
    ],
    moves: [
      [1, "y", -1.3],
      [2, "d", 1, 0, 0, 0.1, 0.8]
    ]
  },
  // The two links pull apart and meet again.
  link: {
    parts: [
      ["s", "M10.4 13.6a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.1 1.1", 2.2],
      ["s", "M13.6 10.4a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.1-1.1", 2.2]
    ],
    moves: [
      [0, "x", -0.9],
      [0, "y", 0.9],
      [1, "x", 0.9],
      [1, "y", -0.9]
    ]
  },
  // An open box over a ticked line; the tick is drawn again.
  todo: {
    parts: [
      ["f", "M5.3 3.9h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z"],
      ["s", "M3.9 16.8l2.1 2.1 3.9-4.3", 2.1],
      ["s", "M13.8 7.4h6.7M13.8 16.9h6.7", 2.2]
    ],
    moves: [[1, "d", 1]]
  },
  bookmark: {
    parts: [["f", "M6.5 4.8a2.3 2.3 0 0 1 2.3-2.3h6.4a2.3 2.3 0 0 1 2.3 2.3v15.4a.8.8 0 0 1-1.3.6L12 17.3l-4.2 3.5a.8.8 0 0 1-1.3-.6z"]],
    moves: [[-1, "y", -1.7]]
  }
};
