// Interface layout and value mapping. Pure functions: no DOM, no game object, no drawing. What is
// drawn, what takes a click and what the checks measure all come from here. Rects are
// { x, y, w, h } in interface-layer px (src/ui/layer.js).
//
// The game: village and goal along the top with two round buttons, the giant, miracles and build bar
// along the bottom, the two advisors down the left, a marker on a side edge for a village that is off
// screen. A card's rect is its paper; its ribbon stands RIBBON px above it.

export const MARGIN = 6;
export const RIBBON = 6;
export const GAP = 4;

export const VILLAGE_CARD = Object.freeze({ w: 128, h: 40, scale: { x: 20, y: 27, w: 88, h: 4 } });
export const GOAL = Object.freeze({ w: 170, h: 28, narrow: 118, bar: { x: 34, y: 11, h: 7 } });
export const GIANT = Object.freeze({ w: 132, narrow: 50, h: 54, bar: { x: 62, y: 22, step: 9, w: 60, h: 4 } });
export const MIRACLES = Object.freeze({ w: 168, h: 46, bar: { x: 20, y: 9, w: 118, h: 5 }, slot: { x: 9, y: 19, w: 36, h: 20, step: 38 } });
export const BUILD = Object.freeze({ w: 132, h: 54, slot: { x: 6, y: 8, w: 39, h: 40, step: 41 } });
export const BUTTON = 18;
export const EDGE = Object.freeze({ h: 20 });
/** Debug panel (src/ui/debug.js). */
export const DEBUG = Object.freeze({ w: 156, line: 7 });
export const MENU = Object.freeze({ w: 300, h: 268, row: 27, side: 16 });

export const clamp01 = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
export const clampSigned = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0);
export const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const contains = (r, x, y) => !!r && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
/** A card with the ribbon above it. */
export const withRibbon = (r) => ({ x: r.x, y: r.y - RIBBON, w: r.w, h: r.h + RIBBON });

/** Panel rects for a W x H layer. giant: there is a creature; debug: its mind panel is open. */
export function layout(W, H, { giant = true, debug = false } = {}) {
  const top = MARGIN + RIBBON;
  const village = { x: MARGIN, y: top, w: VILLAGE_CARD.w, h: VILLAGE_CARD.h };
  const pause = { x: W - MARGIN - BUTTON, y: MARGIN + 2, w: BUTTON, h: BUTTON };
  const sound = { ...pause, x: pause.x - BUTTON - 3 };
  // the goal sits in the middle, moved and narrowed to stay between the village and the buttons
  const left = village.x + village.w + 20, room = sound.x - GAP - left;
  const goal = { x: 0, y: top, w: Math.max(GOAL.narrow, Math.min(GOAL.w, room)), h: GOAL.h };
  goal.x = Math.max(left, Math.min(Math.round((W - goal.w) / 2), sound.x - GAP - goal.w));

  const base = (h) => H - MARGIN - h;
  const small = W < GIANT.w + MIRACLES.w + BUILD.w + 2 * MARGIN + 2 * GAP;
  const giantCard = giant ? { x: MARGIN, y: base(GIANT.h), w: small ? GIANT.narrow : GIANT.w, h: GIANT.h, small } : null;
  const build = { x: W - MARGIN - BUILD.w, y: base(BUILD.h), w: BUILD.w, h: BUILD.h };
  const from = giantCard ? giantCard.x + giantCard.w + GAP : MARGIN, to = build.x - GAP;
  const mx = Math.round((W - MIRACLES.w) / 2);
  const miracles = { x: Math.max(from, Math.min(mx, to - MIRACLES.w)), y: base(MIRACLES.h), w: MIRACLES.w, h: MIRACLES.h };
  const slots = (r, s, n) => Array.from({ length: n }, (_, i) => ({ x: r.x + s.x + i * s.step, y: r.y + s.y, w: s.w, h: s.h }));
  const L = {
    W, H, village, goal, sound, pause, giant: giantCard, miracles, build,
    miracleSlots: slots(miracles, MIRACLES.slot, 4),
    buildSlots: slots(build, BUILD.slot, 3),
    /** Where the advisors' faces start, and how low their words may reach. */
    advice: { x: MARGIN, y: village.y + village.h + 12, bottom: (giantCard ? giantCard.y : H) - 14 },
    edgeY: Math.round(H * 0.4),
    debug: null,
  };
  if (debug) {
    const y = pause.y + pause.h + GAP;
    L.debug = { x: W - MARGIN - DEBUG.w, y, w: DEBUG.w, h: build.y - RIBBON - GAP - y };
  }
  return L;
}

/** Rects of the game panels that keep the pointer (the hand must not act through them). */
export function panelRects(L) {
  return [withRibbon(L.village), { ...withRibbon(L.goal), x: L.goal.x - 14, w: L.goal.w + 14 }, L.sound, L.pause, L.giant && withRibbon(L.giant), withRibbon(L.miracles), withRibbon(L.build), L.debug].filter(Boolean);
}

/** The pause menu's rect and the parts of it that take a click. */
export function menuLayout(W, H) {
  const w = MENU.w, h = Math.min(MENU.h, H - 16);
  const r = { x: Math.round((W - w) / 2), y: Math.max(14, Math.round((H - h) / 2) + 6), w, h: 0 };
  const short = H < MENU.h + 24; // no room for the four how-to-play rows: the settings alone
  const rows = r.y + 20, set = short ? rows : rows + 12 + 4 * MENU.row + 6;
  const x1 = r.x + MENU.side, x2 = r.x + 174;
  const items = [
    { id: 'volume', kind: 'slider', label: 'Sound', x: x1, y: set + 16, w: 142, h: 13, track: { x: x1 + 58, w: 70 } },
    { id: 'uiSize', kind: 'slider', label: 'Menu size', x: x1, y: set + 31, w: 142, h: 13, track: { x: x1 + 58, w: 70 } },
    { id: 'hints', kind: 'toggle', label: 'Hints', x: x2, y: set + 16, w: 110, h: 13 },
    { id: 'effects', kind: 'toggle', label: 'Shake and flash', x: x2, y: set + 31, w: 110, h: 13 },
    { id: 'edgePan', kind: 'toggle', label: 'Edge scrolling', x: x2, y: set + 46, w: 110, h: 13 },
    { id: 'close', kind: 'button', label: 'Keep playing', x: r.x + 90, y: set + 66, w: 120, h: 22 },
  ];
  r.h = set + 66 + 22 + 12 - r.y;
  return { r, short, rows, set, items };
}

// ---------------------------------------------------------------- values -> pixels
/** Filled pixels of a bar `inner` px long for value v in [0, max]; anything above 0 shows a pixel. */
export function barFill(v, max, inner) {
  if (!(max > 0) || !(v > 0)) return 0;
  return Math.max(1, Math.round(clamp01(v / max) * inner));
}
/** Signed scale w px wide: signed fill from the centre. */
export function signedFill(v, w) {
  return Math.round(clampSigned(v) * Math.floor(w / 2)) || 0;
}
/** Belief bar: total fill and the share of it won by wonder; fear is the rest. */
export function beliefFill(belief, mix, inner) {
  const fill = barFill(belief, 1, inner);
  const im = Math.max(0, Number.isFinite(mix?.impress) ? mix.impress : 0), sc = Math.max(0, Number.isFinite(mix?.scare) ? mix.scare : 0);
  const impress = im + sc > 0 ? Math.round((fill * im) / (im + sc)) : fill;
  return { fill, impress, scare: fill - impress };
}
/** Whole percent, rounded down so 100 shows only when it is won. */
export const pct = (v) => Math.floor(clamp01(v) * 100 + 1e-6);
/** A count short enough for a card: 340, 9999, 15k. */
export const short = (n) => (n >= 10000 ? `${Math.floor(n / 1000)}k` : String(Math.floor(Math.max(0, n) || 0)));
