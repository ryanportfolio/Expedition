// The game panels: village, goal, giant, miracles, build bar, buttons, the advisors, the markers for
// a village off screen, and tips. Pure drawing from a view model (built in src/systems/ui.js) into the
// interface layer; each function returns what it drew so checks can compare the frame with the state.
import { getSprite } from '../art/registry.js';
import { PAPER, INK, CLAY, GREEN, RED, GOLD, BLUE, TEAL, LINE, px, rect, round, disc, text, textWidth, wrap, paper, ribbon, tile, bar, knob, icon, iconSize, picture, faded } from './theme.js';
import { VILLAGE_CARD, GOAL, GIANT, MIRACLES, BUTTON, EDGE, MARGIN, barFill, signedFill, beliefFill, pct, short, clamp01 } from './layout.js';
import { costOf, BUILD_KINDS } from './build.js';
import { rgba } from '../render/buffer.js';

export const MIRACLE_ORDER = Object.freeze(['rain', 'heal', 'fire', 'lightning']);
export const NEEDS = Object.freeze(['hunger', 'fatigue', 'boredom']);
const NEED_ICON = { hunger: 'bowl', fatigue: 'moon', boredom: 'ball' };
const NEED_RAMP = { hunger: RED, fatigue: BLUE, boredom: TEAL };
const SKY = rgba('#f6cf9a'), LAND = rgba('#7d9c37');
const at = (r, b) => ({ x: r.x + b.x, y: r.y + b.y, w: b.w, h: b.h });

/** People, stock, and how the player is seen, from cruel to kind. */
export function drawVillage(c, r, v) {
  paper(c, r);
  ribbon(c, 'Your village', r.x + 8, r.y - 6);
  // spread the four counts over the card: long numbers close the gaps instead of running out of it
  const items = [['person', v.people], ['grain', v.grain], ['wood', v.wood], ['ore', v.ore]].map(([n, val]) => ({ n, s: short(val) }));
  const wide = items.reduce((a, i) => a + 10 + textWidth(i.s), 0);
  const gap = Math.max(1, Math.min(6, Math.floor((r.w - 14 - wide) / 3)));
  let x = r.x + 7;
  for (const { n, s } of items) {
    if (n === 'person') icon(c, n, x, r.y + 11); else picture(c, getSprite(n), x, r.y + 12);
    text(c, s, x + 10, r.y + 12, INK[1]);
    x += 10 + textWidth(s) + gap;
  }
  const s = at(r, VILLAGE_CARD.scale), half = s.w >> 1, f = signedFill(v.alignment, s.w);
  icon(c, 'skull', r.x + 8, s.y - 1);
  icon(c, 'sun', s.x + s.w + 5, s.y - 2);
  bar(c, s, [[Math.abs(f), f < 0 ? RED : GREEN]], half + Math.min(0, f));
  rect(c, s.x + half, s.y - 1, 1, s.h + 2, INK[2]);
  knob(c, s.x + Math.max(2, Math.min(s.w - 3, half + f)), s.y - 3);
  return { alignment: { rect: s, fill: f } };
}

/** What the player is working toward: the other village, won by wonder (gold) and fear (red). */
export function drawGoal(c, r, v) {
  paper(c, r);
  ribbon(c, v.won ? 'Their village is yours' : r.w < 140 ? 'Win them over' : 'Win over their village', r.x + (r.w >> 1) + 6, r.y - 6, { align: 'c' });
  picture(c, getSprite('house', { owner: 'rival', stage: 'done' }), r.x - 14, r.y - 4, [9, 0, 41, 22]);
  const label = `${pct(v.belief)}%`, lw = 25;
  const b = { x: r.x + GOAL.bar.x, y: r.y + GOAL.bar.y, w: r.w - GOAL.bar.x - lw - 12, h: GOAL.bar.h };
  const f = beliefFill(v.belief, v.mix, b.w);
  bar(c, b, [[f.impress, GOLD], [f.scare, RED]]);
  // quarter marks: progress never slips back past one that was reached
  for (const q of [1, 2, 3]) rect(c, b.x + Math.round((b.w * q) / 4), b.y + b.h - 2, 1, 2, INK[2]);
  text(c, label, r.x + r.w - 9, r.y + GOAL.bar.y, v.fading ? RED[1] : INK[1], { align: 'r' });
  return { rect: b, ...f };
}

export function drawButton(c, r, name, hot) {
  paper(c, r, { r: 6, rule: false });
  const s = iconSize(name);
  if (hot) round(c, r.x + 2, r.y + 2, r.w - 4, r.h - 5, 4, PAPER[4]);
  icon(c, name, r.x + ((BUTTON - s.w) >> 1), r.y + ((BUTTON - s.h) >> 1));
}

/** The giant's portrait, its mood in a word, and its three needs. */
export function drawGiant(c, r, g) {
  paper(c, r);
  const p = { x: r.x + 6, y: r.y + 5, w: 38, h: 42 };
  round(c, p.x, p.y, p.w, p.h, 3, g.urgent ? RED[2] : INK[2]);
  round(c, p.x + 1, p.y + 1, p.w - 2, p.h - 2, 2, SKY);
  rect(c, p.x + 2, p.y + p.h - 11, p.w - 4, 9, LAND);
  const face = getSprite('creature', { pose: 'idle', frame: 0, facing: 'se', lean: g.look });
  picture(c, face, p.x + 3, p.y + 1, [face.ax + (face.crown?.[0] ?? 0) - 16, -2, 34, 40]);
  if (r.small) return { needs: null };
  ribbon(c, 'Your giant', r.x + 50, r.y - 6);
  text(c, g.mood, r.x + 50, r.y + 11, g.urgent ? RED[1] : INK[1]);
  const needs = {};
  NEEDS.forEach((n, i) => {
    const b = { ...at(r, GIANT.bar), y: r.y + GIANT.bar.y + i * GIANT.bar.step };
    icon(c, NEED_ICON[n], r.x + 50, b.y - 1);
    const fill = barFill(clamp01(g.needs?.[n]), 1, b.w);
    bar(c, b, [[fill, NEED_RAMP[n]]]);
    needs[n] = { rect: b, fill };
  });
  return { needs };
}

/** Worship as a bar, then the four miracles with their price; faded when worship is short. */
export function drawMiracles(c, r, slots, v, hot) {
  paper(c, r);
  ribbon(c, 'Miracles', r.x + (r.w >> 1), r.y - 6, { align: 'c' });
  icon(c, 'flame', r.x + 8, r.y + 5);
  const b = at(r, MIRACLES.bar), fill = barFill(v.power, v.powerCap, b.w);
  bar(c, b, [[fill, GOLD]]);
  text(c, String(Math.floor(v.power)), r.x + r.w - 8, r.y + 8, INK[1], { align: 'r' });
  const lit = {};
  MIRACLE_ORDER.forEach((m, i) => {
    const s = slots[i], cost = v.costs[m] ?? 0;
    lit[m] = v.power >= cost;
    tile(c, s, hot === `miracle:${m}` ? 'hot' : lit[m] ? 'on' : 'off');
    picture(c, getSprite('orb', { miracle: m }), s.x + 5, s.y + 5, undefined, { lut: lit[m] ? c.lut : faded(c.lut) });
    text(c, String(cost), s.x + 19, s.y + 6, lit[m] ? INK[1] : INK[4]);
  });
  return { rect: b, fill, lit };
}

const HOUSES = {
  house: [{ owner: 'player', stage: 'done', look: 2 }, [6, 6, 37, 26]],
  field: [{ owner: 'player', stage: 'done', growth: 1 }, [28, 0, 37, 24]],
  store: [{ owner: 'player', stage: 'done' }, [12, 0, 37, 26]],
};
/** What the player may build, with its price in wood. */
export function drawBuild(c, r, slots, v, hot) {
  paper(c, r);
  ribbon(c, 'Build', r.x + 8, r.y - 6);
  BUILD_KINDS.forEach((k, i) => {
    const s = slots[i], [opts, crop] = HOUSES[k], can = v.wood >= costOf(k);
    tile(c, s, v.kind === k || hot === `build:${k}` ? 'hot' : 'on');
    picture(c, getSprite(k, opts), s.x + 1, s.y + 2, crop);
    rect(c, s.x + 1, s.y + 28, s.w - 2, 1, PAPER[4]);
    picture(c, getSprite('wood'), s.x + 6, s.y + 31);
    text(c, String(costOf(k)), s.x + 18, s.y + 31, can ? INK[1] : RED[1]); // red: planned now, it waits for wood
  });
}

const FACE = 18;
/** One advisor's rects for the words they say: the face, the paper, and the cross that hides it. */
export function adviceRects(x, y, words, maxW) {
  const lines = wrap(words, maxW - 20);
  const w = Math.max(...lines.map((l) => textWidth(l))) + 24, h = Math.max(20, lines.length * LINE + 9);
  const face = { x, y, w: 2 * FACE + 1, h: 2 * FACE + 1 };
  const box = { x: x + 2 * FACE + 8, y: y + FACE - (h >> 1), w, h };
  return { lines, face, box, close: { x: box.x + w - 12, y: box.y + 1, w: 11, h: 11 } };
}
export function drawAdvice(c, who, a, hot) {
  const cx = a.face.x + FACE, cy = a.face.y + FACE;
  disc(c, cx + 1, cy + 2, FACE, 0x73000000);
  disc(c, cx, cy, FACE, INK[1]);
  disc(c, cx, cy, FACE - 1, PAPER[7]);
  disc(c, cx, cy, FACE - 3, INK[2]);
  disc(c, cx, cy, FACE - 4, who === 'lamb' ? GOLD[3] : RED[3]);
  icon(c, who, cx - 9, cy - 9);
  paper(c, a.box, { rule: false });
  for (let i = 0; i < 4; i++) { // the notch toward the face
    rect(c, a.box.x - 3 + i, cy - i, 1, i * 2 + 1, PAPER[6]);
    px(c, a.box.x - 3 + i, cy - i - 1, INK[2]);
    px(c, a.box.x - 3 + i, cy + i + 1, INK[2]);
  }
  px(c, a.box.x - 4, cy, INK[2]);
  a.lines.forEach((l, i) => text(c, l, a.box.x + 7, a.box.y + 6 + i * LINE, INK[1]));
  if (hot) round(c, a.close.x, a.close.y, a.close.w, a.close.h, 2, PAPER[4]);
  icon(c, 'close', a.close.x + 3, a.close.y + 3);
}

const EDGE_LABEL = { rival: 'Their village', home: 'Your village' };
export function edgeRect(L, side, who, row = 0) {
  const w = textWidth(EDGE_LABEL[who]) + 46;
  return { x: side === 'left' ? MARGIN : L.W - MARGIN - w, y: L.edgeY + row * (EDGE.h + GAP_EDGE), w, h: EDGE.h };
}
const GAP_EDGE = 5;
export function drawEdge(c, r, side, who, hot) {
  paper(c, r, { rule: false });
  if (hot) round(c, r.x + 2, r.y + 2, r.w - 4, r.h - 5, 3, PAPER[4]);
  const x = side === 'left' ? r.x + 13 : r.x + 5;
  picture(c, getSprite('house', { owner: who === 'rival' ? 'rival' : 'player', stage: 'done', ...(who === 'home' ? { look: 1 } : {}) }), x, r.y + 3, who === 'rival' ? [19, 0, 20, 14] : [10, 7, 20, 14]);
  text(c, EDGE_LABEL[who], x + 23, r.y + 6, INK[1]);
  icon(c, side, side === 'left' ? r.x + 5 : r.x + r.w - 9, r.y + 6);
}

/** A tip: title in clay, words under it. `near` is the panel it explains, or null for the line above
 * the miracles that tells what just happened or what is under the hand. */
export function tipRect(L, tip, near) {
  const lines = wrap(tip.text ?? '', 168), all = [...(tip.title ? [tip.title] : []), ...lines];
  const w = Math.max(...all.map((l) => textWidth(l))) + 16, h = all.length * LINE + 9;
  let x, y;
  if (near) {
    x = near.x + (near.w >> 1) - (w >> 1);
    y = near.y < L.H / 2 ? near.y + near.h + 5 : near.y - 4 - h;
  } else { x = Math.round((L.W - w) / 2); y = L.miracles.y - 14 - h; }
  return { r: { x: Math.max(MARGIN, Math.min(L.W - MARGIN - w, x)), y, w, h }, lines };
}
export function drawTip(c, { r, lines }, tip) {
  paper(c, r, { rule: false });
  let y = r.y + 6;
  if (tip.title) { text(c, tip.title, r.x + 8, y, tip.bad ? RED[1] : CLAY[1]); y += LINE; }
  for (const l of lines) { text(c, l, r.x + 8, y, INK[1]); y += LINE; }
}
