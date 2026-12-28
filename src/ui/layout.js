// Interface layout and value mapping. Pure functions: no DOM, no game object, no drawing. What is
// drawn, what takes a click and what the checks measure all come from here. Rects are
// { x, y, w, h } in interface-layer px (src/ui/layer.js).
//
// The game keeps to the edges and shows little until asked: a strip of counts top left with what the
// people want under it, the goal in the middle, two round buttons; the giant's portrait, the miracles
// and the build button along the bottom (the button opens a tray of buildings). The advisors speak down
// the left, and a marker stands on a side edge for a village that is off screen. A card's rect is its
// paper; its ribbon stands RIBBON px above it.

export const MARGIN = 6;
export const RIBBON = 6;
export const GAP = 4;

export const STRIP = Object.freeze({ w: 218, h: 20, scale: { w: 40, h: 4 } });
export const WANT = Object.freeze({ h: 26 });
export const GOAL = Object.freeze({ w: 176, h: 34, narrow: 122, bar: { x: 34, y: 10, h: 7 } });
export const GIANT = Object.freeze({ w: 44, h: 46, words: 92 });
export const MIRACLES = Object.freeze({ h: 46, bar: { x: 20, y: 9, h: 4 }, slot: { x: 7, y: 17, w: 27, h: 24, step: 29 } });
export const BUILD = Object.freeze({ w: 50, h: 45, tile: { w: 45, h: 57, step: 48, row: 60 }, cols: 4, pad: 7 });
export const BUTTON = 18;
export const EDGE = Object.freeze({ h: 20 });
/** Debug panel (src/ui/debug.js). */
export const DEBUG = Object.freeze({ w: 156, line: 7 });
export const MENU = Object.freeze({ w: 300, h: 283, row: 27, side: 16 });

export const clamp01 = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
export const clampSigned = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0);
export const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const contains = (r, x, y) => !!r && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
/** A card with the ribbon above it. */
export const withRibbon = (r) => ({ x: r.x, y: r.y - RIBBON, w: r.w, h: r.h + RIBBON });

/** Panel rects for a W x H layer. giant: there is a creature; miracles, kinds: how many of each there
 * are to offer; tray: the buildings are laid out; low: in tiles with no price under them; want: the people want something; words: width of
 * what the giant is doing; debug: its mind panel is open. */
export function layout(W, H, { giant = true, miracles: nm = 6, kinds = 3, tray = false, low = false, want = 0, choices = 1, words = 0, debug = false } = {}) {
  const village = { x: MARGIN, y: MARGIN + 2, w: STRIP.w, h: STRIP.h };
  const pause = { x: W - MARGIN - BUTTON, y: MARGIN + 2, w: BUTTON, h: BUTTON };
  const sound = { ...pause, x: pause.x - BUTTON - 3 };
  // the goal sits in the middle, moved and narrowed to stay between the counts and the buttons
  const left = village.x + village.w + 20, room = sound.x - GAP - left;
  const under = room < GOAL.narrow; // a small window: the goal goes below the counts
  const goal = { x: 0, y: MARGIN + RIBBON + (under ? STRIP.h + 6 : 0), w: under ? GOAL.w : Math.max(GOAL.narrow, Math.min(GOAL.w, room)), h: GOAL.h };
  goal.x = under ? Math.round((W - goal.w) / 2) + 8 : Math.max(left, Math.min(Math.round((W - goal.w) / 2), sound.x - GAP - goal.w));

  const base = (h) => H - MARGIN - h;
  const giantCard = giant ? { x: MARGIN, y: base(GIANT.h), w: GIANT.w, h: GIANT.h } : null;
  const build = { x: W - MARGIN - BUILD.w, y: base(BUILD.h), w: BUILD.w, h: BUILD.h };
  const mw = MIRACLES.slot.x * 2 + nm * MIRACLES.slot.step - (MIRACLES.slot.step - MIRACLES.slot.w);
  const from = giantCard ? giantCard.x + giantCard.w + GAP : MARGIN, to = build.x - GAP;
  const miracles = { x: Math.max(from, Math.min(Math.round((W - mw) / 2), to - mw)), y: base(MIRACLES.h), w: mw, h: MIRACLES.h };
  const doing = giantCard && words ? { x: giantCard.x + giantCard.w + 5, y: giantCard.y + 24, w: Math.min(words + 14, miracles.x - giantCard.x - giantCard.w - 10), h: 18 } : null;
  // a low window lays them out in one row
  const T = low ? { ...BUILD.tile, h: 36, row: 39 } : BUILD.tile, wide = H < 290 && W > kinds * T.step + 2 * BUILD.pad + 2 * MARGIN ? kinds
    : kinds <= 8 ? BUILD.cols : 6;
  const cols = Math.min(wide, kinds), rows = Math.ceil(kinds / wide);
  const tw = cols * T.step - (T.step - T.w) + 2 * BUILD.pad, th = rows * T.row - (T.row - T.h) + 2 * BUILD.pad + 3;
  const trayRect = tray && kinds ? { x: W - MARGIN - tw, y: build.y - RIBBON - 6 - th, w: tw, h: th } : null;
  const S = MIRACLES.slot;
  const out = {
    W, H, village, goal, sound, pause, giant: giantCard, doing: doing && doing.w > 40 ? doing : null, miracles, build, tray: trayRect,
    tabs: trayRect ? [0, 1].map((i) => ({ x: trayRect.x + 8 + i * 30, y: trayRect.y - 15, w: 28, h: 18 })) : [],
    /** The answers on offer, side by side, in what the people want. */
    wantSlots: want ? Array.from({ length: choices }, (_, i) => ({ x: MARGIN + 4 + i * 33, y: village.y + village.h + 8, w: 30, h: 19 })) : [],
    want: want ? { x: MARGIN, y: village.y + village.h + 5, w: want, h: WANT.h } : null,
    miracleSlots: Array.from({ length: nm }, (_, i) => ({ x: miracles.x + S.x + i * S.step, y: miracles.y + S.y, w: S.w, h: S.h })),
    buildSlots: trayRect ? Array.from({ length: kinds }, (_, i) => ({
      x: trayRect.x + BUILD.pad + (i % wide) * T.step, y: trayRect.y + BUILD.pad + 1 + Math.floor(i / wide) * T.row, w: T.w, h: T.h,
    })) : [],
    /** Where the advisors' faces start, and how low their words may reach. */
    advice: { x: MARGIN, y: village.y + village.h + 5 + (want ? WANT.h + 8 : 6), bottom: (giantCard ? giantCard.y : H) - 14 },
    edgeY: Math.round(H * 0.33),
    debug: null,
  };
  if (under && out.want) { out.want.y = goal.y + goal.h + 6; for (const r of out.wantSlots) r.y = out.want.y + 3; out.advice.y = out.want.y + WANT.h + 8; } else if (under) out.advice.y = goal.y + goal.h + 8;
  if (debug) {
    const y = pause.y + pause.h + GAP;
    out.debug = { x: W - MARGIN - DEBUG.w, y, w: DEBUG.w, h: build.y - RIBBON - GAP - y };
  }
  return out;
}

/** Rects of the game panels that keep the pointer (the hand must not act through them). */
export function panelRects(L) {
  return [L.village, L.want, { ...withRibbon(L.goal), x: L.goal.x - 14, w: L.goal.w + 14 }, L.sound, L.pause, L.giant && withRibbon(L.giant), L.doing, withRibbon(L.miracles), withRibbon(L.build), L.tray && { ...L.tray, y: L.tray.y - 15, h: L.tray.h + 15 }, L.debug].filter(Boolean);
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
    { id: 'music', kind: 'slider', label: 'Music', x: x1, y: set + 31, w: 142, h: 13, track: { x: x1 + 58, w: 70 } },
    { id: 'uiSize', kind: 'slider', label: 'Menu size', x: x1, y: set + 46, w: 142, h: 13, track: { x: x1 + 58, w: 70 } },
    { id: 'hints', kind: 'toggle', label: 'Hints', x: x2, y: set + 16, w: 110, h: 13 },
    { id: 'effects', kind: 'toggle', label: 'Shake and flash', x: x2, y: set + 31, w: 110, h: 13 },
    { id: 'edgePan', kind: 'toggle', label: 'Edge scrolling', x: x2, y: set + 46, w: 110, h: 13 },
    { id: 'close', kind: 'button', label: 'Keep playing', x: r.x + 90, y: set + 70, w: 120, h: 22 },
  ];
  r.h = set + 70 + 22 + 12 - r.y;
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
