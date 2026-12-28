// The game panels: the counts, what the people want, the goal, the giant, miracles, the build button and
// its tray, round buttons, the advisors, the markers for a village off screen, and tips. Pure drawing
// from a view model (built in src/systems/ui.js) into the interface layer; functions return what they
// drew so checks can compare the frame with the state.
import { getSprite } from '../art/registry.js';
import { inOurColours } from '../systems/village.js'; // won over: in the player's colours
import { PAPER, INK, CLAY, GREEN, RED, GOLD, LINE, px, rect, round, disc, text, textWidth, wrap, paper, ribbon, tile, bar, knob, icon, iconSize, picture, thumb, halved, faded } from './theme.js';
import { GOAL, BUTTON, EDGE, MARGIN, MIRACLES as BAR, barFill, signedFill, beliefFill, pct, short } from './layout.js';
import { priceOf, TABS } from './build.js';
import { MIRACLES } from '../miracles/tuning.js';
import { rgba } from '../render/buffer.js';
import { makeLut } from '../art/lut.js';

/** Kind ones first, then cruel ones. */
export const MIRACLE_ORDER = MIRACLES;
export const NEEDS = Object.freeze(['hunger', 'fatigue', 'boredom']);
const NEED_ICON = { hunger: 'bowl', fatigue: 'moon', boredom: 'ball' };
const SKY = rgba('#f6cf9a'), LAND = rgba('#7d9c37'), DUSK = rgba('#3b4a7a'), DARK = rgba('#33502f'), STAR = rgba('#ffe9a0'), GLOOM = rgba('#8b6a68'), ASH = rgba('#4d443c');

/** People and beds, stock, and how the player is seen, from cruel to kind, in one strip. */
export function drawVillage(c, r, v) {
  paper(c, r, { rule: false });
  const items = [['person', v.beds ? `${short(v.people)}/${short(v.beds)}` : short(v.people)], ['grain', short(v.grain)], ['wood', short(v.wood)], ['ore', short(v.ore)]];
  const bw = 58, wide = items.reduce((a, [, s]) => a + 10 + textWidth(s), 0);
  const gap = Math.max(1, Math.min(8, Math.floor((r.w - bw - 12 - wide) / 4)));
  let x = r.x + 7;
  for (const [n, s] of items) {
    if (n === 'person') icon(c, n, x, r.y + 5); else picture(c, getSprite(n), x, r.y + 6);
    text(c, s, x + 10, r.y + 6, (n === 'person' && v.beds && v.people >= v.beds) || (n === 'grain' && v.dwindling) ? RED[1] : INK[1]);
    x += 10 + textWidth(s) + gap;
  }
  rect(c, r.x + r.w - bw - 5, r.y + 4, 1, r.h - 9, PAPER[3]);
  const s = { x: r.x + r.w - bw + 11, y: r.y + 8, w: 34, h: 3 }, half = s.w >> 1, f = signedFill(v.alignment, s.w);
  icon(c, 'skull', s.x - 11, s.y - 2);
  icon(c, 'sun', s.x + s.w + 4, s.y - 2);
  bar(c, s, [[Math.abs(f), f < 0 ? RED : GREEN]], half + Math.min(0, f));
  const kx = s.x + Math.max(2, Math.min(s.w - 3, half + f));
  round(c, kx - 2, s.y - 2, 5, 7, 2, INK[1]);
  rect(c, kx - 1, s.y - 1, 3, 5, PAPER[7]);
  return { alignment: { rect: s, fill: f } };
}

/** What the people ask for most, with the building that would give it: a click takes it in hand. */
export const wantWidth = (w) => (w ? textWidth(w.head) + 15 + 33 * Math.max(1, w.choices.length) : 0);
export function drawWant(c, r, slots, w, hot) {
  paper(c, r, { rule: false });
  w.choices.forEach((k, i) => {
    const s = slots[i];
    tile(c, s, hot === `want:${k}` || (w.urgent && !i) ? 'hot' : 'on');
    house(c, k, s);
  });
  text(c, w.head, r.x + 7 + 33 * Math.max(1, w.choices.length), r.y + 9, w.urgent ? RED[1] : INK[1]);
}

/** What the player is working toward: the other village, won by wonder (gold) and fear (red), and the
 * two towns' splendour, the slow road. */
export function drawGoal(c, r, v) {
  paper(c, r);
  if (v.ship) return drawShip(c, r, v.ship);
  ribbon(c, v.won ? 'Their people are yours' : r.w < 140 ? 'Win them over' : 'Win over their people', r.x + (r.w >> 1) + 6, r.y - 6, { align: 'c' });
  const dome = getSprite('house', { owner: 'rival', stage: 'done' });
  picture(c, v.won ? inOurColours(dome) : dome, r.x - 14, r.y - 2, [9, 0, 41, 22]);
  const label = `${pct(v.belief)}%`, lw = 25;
  const b = { x: r.x + GOAL.bar.x, y: r.y + GOAL.bar.y, w: r.w - GOAL.bar.x - lw - 12, h: GOAL.bar.h };
  const f = beliefFill(v.belief, v.mix, b.w);
  bar(c, b, [[f.impress, GOLD], [f.scare, RED]]);
  if (v.soon?.by > 0) { // a miracle in the hand: how far it would take the bar
    const x = b.x + f.impress + f.scare, w = Math.min(b.x + b.w - x, Math.max(3, Math.round((b.w * v.soon.by) / 100)));
    for (let i = 0; i < w; i++) if (i % 3 !== 2) rect(c, x + i, b.y + 1, 1, b.h - 2, v.soon.kind ? GOLD[3] : RED[3]);
  }
  // whose doing: hearts won, skulls frightened
  if (f.impress > 8) icon(c, 'heart', b.x + Math.min(f.impress - 8, 2), b.y);
  if (f.scare > 8) icon(c, 'skull', b.x + f.impress + f.scare - 8, b.y);
  // quarter marks: progress never slips back past one that was reached
  for (const q of [1, 2, 3]) rect(c, b.x + Math.round((b.w * q) / 4), b.y + b.h - 2, 1, 2, INK[2]);
  if (v.last) { // from this flag on one more deed brings everybody
    const x = b.x + Math.round(b.w * v.last), there = v.belief >= v.last;
    rect(c, x, b.y - 3, 1, b.h + 4, INK[0]); rect(c, x + 1, b.y - 3, 4, 3, there ? GOLD[3] : CLAY[2]); rect(c, x + 5, b.y - 2, 1, 1, there ? GOLD[3] : CLAY[2]);
  }
  if (v.soon) text(c, `+${v.soon.by}%`, r.x + r.w - 9, b.y, v.soon.by <= 0 ? INK[4] : v.soon.kind ? GREEN[0] : RED[1], { align: 'r' });
  else text(c, label, r.x + r.w - 9, b.y, INK[1], { align: 'r' });
  const y = r.y + 21;
  if (v.splendour) {
    const [mine, theirs] = v.splendour, ahead = mine > theirs;
    icon(c, 'star', b.x - 1, y - 1);
    const a = r.w < 150 ? `${mine}` : `You ${mine}`;
    text(c, a, b.x + 9, y, ahead ? GREEN[0] : INK[1]);
    text(c, r.w < 150 ? `: ${theirs}` : `Them ${theirs}`, r.x + r.w - 9, y, ahead ? INK[3] : INK[1], { align: 'r' });
  }
  return { rect: b, ...f };
}

/** The next goal once they are won: the ship, how far along it is, and who is aboard. */
function drawShip(c, r, s) {
  ribbon(c, s.boarding ? 'All aboard' : s.ready ? 'Ready to sail' : 'A ship', r.x + (r.w >> 1) + 6, r.y - 6, { align: 'c' });
  const sp = getSprite('ship', { stage: 4, sail: true, mark: 'calm', flap: 1 });
  thumb(c, halved(sp), { x: r.x - 17, y: r.y - 10, w: 48, h: 44 });
  const b = { x: r.x + GOAL.bar.x, y: r.y + GOAL.bar.y, w: r.w - GOAL.bar.x - 14, h: GOAL.bar.h }, fill = barFill(s.progress, 1, b.w);
  bar(c, b, [[fill, s.ready ? GOLD : GREEN]]);
  const room = b.w - (s.giant ? 22 : 0);
  if (s.ready) for (let i = 0, n = Math.max(1, Math.min(13, Math.ceil(s.seats / 2))), w = Math.min(12, Math.floor(room / n)); i < n; i++) { // a place for every two
    if (s.aboard > i * 2) icon(c, 'person', b.x + i * w, r.y + 20); else round(c, b.x + i * w + 2, r.y + 23, 3, 3, 1, PAPER[3]);
  }
  if (s.ready && s.giant) { // the giant's own place, with its face: pale until it is aboard
    const f = giantFace(s.look), x = b.x + b.w - 19;
    round(c, x, r.y + 15, 20, 17, 3, s.giant === 'aboard' ? GOLD[2] : PAPER[3]);
    round(c, x + 1, r.y + 16, 18, 15, 2, s.giant === 'aboard' ? SKY : PAPER[5]);
    picture(c, f, x + 1, r.y + 16 + (s.giant === 'coming' && s.beat ? 1 : 0), crop(f, 18, 15, 1), s.giant === 'aboard' ? {} : { lut: faded(c.lut) });
  }
  if (s.boarding) { const q = shipCross(r); round(c, q.x, q.y, q.w, q.h, 2, s.hot ? CLAY[2] : PAPER[4]); icon(c, 'close', q.x + 3, q.y + 3); }
  return { rect: b, fill, impress: fill, scare: 0 };
}
/** The cross that calls everybody back off the ship, on its card r. */
export const shipCross = (r) => ({ x: r.x + r.w - 14, y: r.y - 1, w: 11, h: 11 });
const giantFace = (look) => halved(getSprite('creature', { pose: 'idle', frame: 0, facing: 'se', lean: look }));

export function drawButton(c, r, name, hot) {
  paper(c, r, { r: 6, rule: false });
  const s = iconSize(name);
  if (hot) round(c, r.x + 2, r.y + 2, r.w - 4, r.h - 5, 4, PAPER[4]);
  icon(c, name, r.x + ((BUTTON - s.w) >> 1), r.y + ((BUTTON - s.h) >> 1));
}

/** The giant's portrait, a badge when it needs something, and what it is doing beside it. */
export function drawGiant(c, L, g, hot) {
  const r = L.giant;
  paper(c, r, { rule: false });
  const p = { x: r.x + 4, y: r.y + 4, w: r.w - 8, h: r.h - 9 };
  round(c, p.x, p.y, p.w, p.h, 3, hot ? CLAY[2] : g.urgent ? RED[2] : INK[2]);
  const burnt = g.look <= -3;
  round(c, p.x + 1, p.y + 1, p.w - 2, p.h - 2, 2, g.asleep ? DUSK : burnt ? GLOOM : SKY);
  rect(c, p.x + 2, p.y + p.h - 10, p.w - 4, 8, g.asleep ? DARK : burnt ? ASH : LAND);
  if (g.asleep) for (const [x, y] of [[6, 5], [p.w - 9, 9], [p.w - 16, 4]]) px(c, p.x + x, p.y + y, STAR);
  // its face as it is now: asleep, glad, sad or startled, green or burnt as it has turned out
  const s = getSprite('creature', { pose: 'idle', frame: 0, facing: 'se', lean: g.look, ...(g.face ? { face: g.face } : null) });
  picture(c, s, p.x + 2, p.y + 2 + (g.asleep ? 2 : 0), crop(s, p.w - 4, p.h - 4 - (g.asleep ? 2 : 0), 0), { lut: makeLut((g.look ?? 0) / 5) });
  if (g.asleep) for (const [x, y, n] of [[p.w - 12, 12, 4], [p.w - 7, 5, 3]]) { rect(c, p.x + x, p.y + y, n, 1, PAPER[7]); rect(c, p.x + x, p.y + y + n - 1, n, 1, PAPER[7]); for (let i = 0; i < n; i++) px(c, p.x + x + n - 1 - i, p.y + y + i, PAPER[7]); }
  if (g.need) {
    disc(c, r.x + r.w - 5, r.y + 5, 7, INK[1]);
    disc(c, r.x + r.w - 5, r.y + 5, 6, PAPER[7]);
    icon(c, NEED_ICON[g.need], r.x + r.w - 8, r.y + 2);
  }
  if (!L.doing) return;
  paper(c, L.doing, { rule: false });
  text(c, g.doing, L.doing.x + 7, L.doing.y + 5, g.urgent ? RED[1] : INK[1]);
}
/** The w x h part of sprite s round its middle column, starting `down` px under its top. */
function crop(s, w, h, down) {
  let top = 0;
  while (top < s.h && !s.data.subarray(top * s.w, (top + 1) * s.w).some((v) => v)) top++;
  let sum = 0, n = 0;
  for (let j = top; j < Math.min(s.h, top + h); j++) for (let i = 0; i < s.w; i++) if (s.data[j * s.w + i]) { sum += i; n++; }
  return [Math.round((n ? sum / n : s.w / 2) - w / 2), Math.max(0, top - 2 + down), w, h];
}

/** Worship as a bar, then the miracles as orbs with their price; faded when worship is short. */
export function drawMiracles(c, r, slots, v, hot) {
  paper(c, r, { rule: false });
  ribbon(c, v.flameless ? 'Flame stolen!' : 'Miracles', r.x + (r.w >> 1), r.y - 6, { align: 'c' });
  icon(c, v.flameless ? 'cold' : 'flame', r.x + 7, r.y + 5);
  const b = { x: r.x + BAR.bar.x, y: r.y + BAR.bar.y, w: r.w - BAR.bar.x - 30, h: BAR.bar.h }, fill = barFill(v.power, v.powerCap, b.w);
  bar(c, b, [[fill, v.flameless ? INK : GOLD]]); // nothing comes in while their god has the temple's fire
  text(c, String(Math.floor(v.power)), r.x + r.w - 7, r.y + 8, INK[1], { align: 'r' });
  const lit = {};
  v.miracles.forEach((m, i) => {
    const s = slots[i], cost = v.costs[m] ?? 0;
    lit[m] = v.power >= cost;
    if (v.mighty) { // full to the brim: the next one is mighty, and every orb burns with it
      round(c, s.x - 2, s.y - 2, s.w + 4, s.h + 4, 5, v.mighty & 1 ? GOLD[3] : GOLD[2]);
    }
    tile(c, s, hot === `miracle:${m}` ? 'hot' : lit[m] ? 'on' : 'off');
    picture(c, getSprite('orb', { miracle: m }), s.x + ((s.w - 13) >> 1), s.y + 1, undefined, { lut: lit[m] ? c.lut : faded(c.lut) });
    text(c, String(cost), s.x + (s.w >> 1), s.y + 15, lit[m] ? INK[1] : INK[4], { align: 'c' });
  });
  return { rect: b, fill, lit };
}

const LOOKS = { house: { look: 2 }, field: { growth: 1 } };
const pictureOf = (k) => getSprite(k, { owner: 'player', stage: 'done', ...LOOKS[k] });
/** A building at half size in the middle of rect s. */
function house(c, k, s) { thumb(c, pictureOf(k), s, k); }

/** The button that lays out the buildings. */
export function drawBuildButton(c, r, v, hot) {
  paper(c, r, { rule: false });
  tile(c, { x: r.x + 4, y: r.y + 5, w: r.w - 8, h: r.h - 11 }, hot || v.tray ? 'hot' : 'on');
  house(c, v.kind ?? 'house', { x: r.x + 5, y: r.y + 7, w: r.w - 10, h: r.h - 14 });
  ribbon(c, 'Build', r.x + (r.w >> 1), r.y - 6, { align: 'c' });
  if (v.fresh.length) icon(c, 'star', r.x + r.w - 9, r.y - 8);
}
function drawTab(c, r, t, hot, on = false) {
  round(c, r.x, r.y, r.w, r.h, 4, INK[2]);
  round(c, r.x + 1, r.y + 1, r.w - 2, r.h, 3, on ? PAPER[6] : hot === `tab:${t}` ? PAPER[5] : PAPER[4]);
  if (on) rect(c, r.x + 1, r.y + r.h - 3, r.w - 2, 5, PAPER[6]);
  icon(c, t === 'trim' ? 'flower' : 'roof', r.x + 9, r.y + 4);
}
/** What the player may build, with its price in wood and ore. */
export function drawTray(c, L, v, hot) {
  const r = L.tray, slots = L.buildSlots;
  TABS.forEach((t, i) => { if (t !== v.tray) drawTab(c, L.tabs[i], t, hot); });
  paper(c, r);
  TABS.forEach((t, i) => { if (t === v.tray) drawTab(c, L.tabs[i], t, hot, true); });
  v.kinds.forEach((k, i) => {
    const s = slots[i], { wood, ore } = priceOf(k);
    tile(c, s, v.kind === k || hot === `build:${k}` ? 'hot' : 'on');
    house(c, k, { x: s.x + 1, y: s.y + 2, w: s.w - 2, h: 30 });
    if (v.fresh.includes(k)) icon(c, 'star', s.x + 2, s.y + 2);
    if (v.wants === k) icon(c, 'heart', s.x + s.w - 10, s.y + 3);
    if (v.tray === 'trim') return; // free
    rect(c, s.x + 1, s.y + 33, s.w - 2, 1, PAPER[4]);
    // red: planned now, it waits for the wood or ore
    if (!wood && !ore) return; // free
    const parts = [['wood', wood, v.wood], ...(ore ? [['ore', ore, v.ore]] : [])];
    parts.forEach(([n, cost, have], j) => {
      const y = s.y + 36 + (parts.length > 1 ? j * 10 : 5);
      picture(c, getSprite(n), s.x + 5, y);
      text(c, short(cost), s.x + s.w - 5, y, have >= cost ? INK[1] : RED[1], { align: 'r' });
    });
  });
}

/** Big news, for a few seconds in the middle: the moments worth stopping for. */
export function drawBanner(c, L, b) {
  // in play it stands low, over the miracles: what it speaks of happens in the middle and at the temple
  const top = L.miracles ? L.miracles.y - 62 : L.goal.y + L.goal.h;
  if (!b.text) { ribbon(c, b.title, L.W >> 1, top + (L.miracles ? 30 : 16), { k: 2, align: 'c' }); return; }
  const w = Math.max(textWidth(b.title, 2) + 24, textWidth(b.text) + 40), x = L.W >> 1, y = top + (L.miracles ? 12 : 22);
  paper(c, { x: x - (w >> 1), y: y + 10, w, h: 28 }, { rule: false });
  ribbon(c, b.title, x, y - 6, { k: 2, align: 'c' });
  text(c, b.text, x, y + 22, INK[1], { align: 'c' });
}

const FACE = 13;
/** One advisor's rects for the words they say: the face, the paper, and the cross that hides it. */
export function adviceRects(x, y, words, maxW, folded = false) {
  const lines = wrap(words, maxW - 20);
  const w = Math.max(...lines.map((l) => textWidth(l))) + 24, h = Math.max(20, lines.length * LINE + 9);
  const face = { x, y, w: 2 * FACE + 1, h: 2 * FACE + 1 };
  if (folded) return { lines: [], face, box: null, close: null };
  const box = { x: x + 2 * FACE + 8, y: y + FACE - (h >> 1), w, h };
  return { lines, face, box, close: { x: box.x + w - 12, y: box.y + 1, w: 11, h: 11 } };
}
export function drawAdvice(c, who, a, hot) {
  const cx = a.face.x + FACE, cy = a.face.y + FACE;
  disc(c, cx + 1, cy + 2, FACE, 0x73000000);
  disc(c, cx, cy, FACE, INK[1]);
  disc(c, cx, cy, FACE - 1, PAPER[7]);
  disc(c, cx, cy, FACE - 2, INK[2]);
  disc(c, cx, cy, FACE - 3, who === 'lamb' ? GOLD[3] : RED[3]);
  icon(c, who, cx - 9, cy - 9, FACE - 3);
  if (!a.box) { // folded away: a small mark says there is something to hear
    disc(c, a.face.x + 2 * FACE - 3, a.face.y + 4, 4, INK[1]);
    disc(c, a.face.x + 2 * FACE - 3, a.face.y + 4, 3, CLAY[2]);
    rect(c, a.face.x + 2 * FACE - 3, a.face.y + 2, 1, 3, PAPER[7]);
    px(c, a.face.x + 2 * FACE - 3, a.face.y + 6, PAPER[7]);
    return;
  }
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

const EDGE_LABEL = { rival: 'Their village', home: 'Your village', ship: 'Your ship' };
export function edgeRect(L, side, who, row = 0) {
  const w = textWidth(EDGE_LABEL[who]) + 46;
  return { x: side === 'left' ? MARGIN : L.W - MARGIN - w, y: L.edgeY + row * (EDGE.h + GAP_EDGE), w, h: EDGE.h };
}
const GAP_EDGE = 5;
export function drawEdge(c, r, side, who, hot) {
  paper(c, r, { rule: false });
  if (hot) round(c, r.x + 2, r.y + 2, r.w - 4, r.h - 5, 3, PAPER[4]);
  const x = side === 'left' ? r.x + 13 : r.x + 5;
  if (who === 'ship') picture(c, halved(halved(halved(getSprite('ship', { stage: 4, sail: true, mark: 'calm', flap: 1 })))), x - 3, r.y + 1, [1, 1, 25, 18]);
  else picture(c, getSprite('house', { owner: who === 'rival' ? 'rival' : 'player', stage: 'done', ...(who === 'home' ? { look: 1 } : {}) }), x, r.y + 3, who === 'rival' ? [19, 0, 20, 14] : [10, 7, 20, 14]);
  text(c, EDGE_LABEL[who], x + 23, r.y + 6, INK[1]);
  icon(c, side, side === 'left' ? r.x + 5 : r.x + r.w - 9, r.y + 6);
}

/** A tip: title in clay, words under it. `near` is the panel it explains, or null for the line above
 * the miracles that tells what just happened or what is under the hand. */
export function tipRect(L, tip, near) {
  const lines = tip.text ? wrap(tip.text, 150) : [], all = [...(tip.title ? [tip.title] : []), ...lines];
  const w = Math.max(...all.map((l) => textWidth(l))) + 16, h = all.length * LINE + 9;
  let x, y;
  if (near) {
    x = near.x + (near.w >> 1) - (w >> 1);
    y = near.y < L.H / 2 ? near.y + near.h + 5 : near.y - 4 - h;
  } else { x = Math.round((L.W - w) / 2); y = L.miracles.y - (L.banner ? 66 : 14) - h; if (L.tray && x + w > L.tray.x - 4) x = L.tray.x - 6 - w; }
  return { r: { x: Math.max(MARGIN, Math.min(L.W - MARGIN - w, x)), y, w, h }, lines };
}
export function drawTip(c, { r, lines }, tip) {
  paper(c, r, { rule: false });
  let y = r.y + 6;
  if (tip.title) { text(c, tip.title, r.x + 8, y, tip.bad ? RED[1] : CLAY[1]); y += LINE; }
  for (const l of lines) { text(c, l, r.x + 8, y, INK[1]); y += LINE; }
}
