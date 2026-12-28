// Full screens on the interface layer: the title over the live island, the pause menu (how to play and
// settings), and the card shown once when the other village is won.
import { getSprite } from '../art/registry.js';
import { FONTS } from 'pixelfx';
import { PAPER, INK, CLAY, GOLD, rect, text, textWidth, wrap, LINE, paper, ribbon, button, tile, bar, knob, toggle, icon, picture } from './theme.js';
import { MENU, menuLayout } from './layout.js';

export const TITLE = 'Expedition';
export const TITLE_LINE = 'Be a kind god, or a terrible one.';
export const WIN_HEAD = 'The village is yours';
export const WIN_HOW = { impress: 'They kneel in awe of your kindness.', scare: 'They kneel in fear of your anger.' };
const DIM = 0x8c000000;

/** Carved title letters: each font pixel a scale x scale block, lit on top, shaded below, outlined. */
function carved(c, str, x, y, scale) {
  const F = FONTS.big, cells = [];
  let cx = 0;
  for (const ch of str.toUpperCase()) {
    const g = F.glyphs[ch];
    if (!g) { cx += F.space + F.gap; continue; }
    g.rows.forEach((r, j) => r.forEach((v, i) => { if (v) cells.push([cx + i, j]); }));
    cx += g.w + F.gap;
  }
  const on = new Set(cells.map(([a, b]) => `${a},${b}`));
  for (const [a, b] of cells) rect(c, x + a * scale - 1, y + b * scale - 1, scale + 2, scale + 4, INK[0]);
  for (const [a, b] of cells) {
    const X = x + a * scale, Y = y + b * scale;
    rect(c, X, Y, scale, scale, PAPER[6]);
    if (!on.has(`${a},${b - 1}`)) rect(c, X, Y, scale, 1, PAPER[7]);
    if (!on.has(`${a},${b + 1}`)) rect(c, X, Y + scale - 1, scale, 1, PAPER[3]);
  }
}
const carvedWidth = (str, scale) => { const F = FONTS.big; let w = 0; for (const ch of str.toUpperCase()) w += (F.glyphs[ch]?.w ?? F.space) + F.gap; return (w - F.gap) * scale; };

/** `saved`: there is a game to go on with, so there are two buttons. */
export function titleRects(W, H, saved = false) {
  const scale = W >= 400 ? 5 : 4, tw = carvedWidth(TITLE, scale);
  const y = Math.round(H * 0.045);
  const play = { x: (W >> 1) - 50, y: H - 24 - Math.round(H * 0.1), w: 100, h: 24 };
  return { scale, title: { x: Math.round((W - tw) / 2), y, w: tw, h: 7 * scale }, play, fresh: saved ? { x: (W >> 1) - 32, y: play.y + 29, w: 64, h: 18 } : null };
}
/** saved: { people } of the game that waits, or null; sure: New has been pressed once. */
export function drawTitle(c, hot, saved = null, sure = false) {
  // the island is the picture: only the sky side is shaded, for the letters
  const deep = Math.round(c.h * 0.5);
  for (let y = 0; y < deep; y++) rect(c, 0, y, c.w, 1, (Math.round(0x78 * (1 - y / deep) ** 1.3) << 24) >>> 0);
  const T = titleRects(c.w, c.h, !!saved), { title: t } = T;
  carved(c, TITLE, t.x, t.y, T.scale);
  text(c, TITLE_LINE, c.w >> 1, t.y + t.h + 9, GOLD[3], { align: 'c', outline: INK[0] });
  if (!saved) { button(c, T.play, 'Play', hot === 'play'); return T; }
  button(c, T.play, 'Continue', hot === 'play');
  // how many wait for you, over the button
  const n = String(saved.people), w = textWidth(n) + 13, x = (c.w >> 1) - (w >> 1);
  icon(c, 'person', x, T.play.y - 13);
  text(c, n, x + 13, T.play.y - 12, PAPER[7], { outline: INK[0] });
  button(c, T.fresh, sure ? 'Sure?' : 'New', hot === 'fresh');
  return T;
}

const HOW = [
  ['hand-grab', 'Hold the left button', 'Lift people, trees and rocks. Flick to throw.'],
  ['hand-stroke', 'Rub your giant', 'It does more of what it just did.'],
  ['hand-slap', 'Right-click your giant', 'It learns not to do that.'],
  ['orb', 'Drop an orb from the temple', 'A miracle happens where it lands.'],
];
/** items: menuLayout().items; at: the item the keyboard is on, or -1. */
export function drawMenu(c, settings, hot, at) {
  const M = menuLayout(c.w, c.h), { r } = M;
  rect(c, 0, 0, c.w, c.h, DIM);
  paper(c, r, { r: 6 });
  ribbon(c, 'Paused', c.w >> 1, r.y - 12, { k: 2, align: 'c' });
  if (!M.short) {
    HOW.forEach(([art, head, line], i) => {
      const s = { x: r.x + MENU.side, y: M.rows + i * MENU.row, w: 34, h: 24 };
      tile(c, s);
      if (art === 'orb') picture(c, getSprite('orb', { miracle: 'rain' }), s.x + 8, s.y + 3, undefined, { k: 2 });
      else half(c, getSprite(art), s);
      text(c, head, s.x + 42, s.y + 3, INK[1]);
      text(c, line, s.x + 42, s.y + 14, INK[3]);
    });
    text(c, 'Move: WASD, arrows or middle button.  Zoom: wheel.', r.x + MENU.side, M.rows + 4 * MENU.row + 1, INK[3]);
    rect(c, r.x + MENU.side, M.set + 2, r.w - 2 * MENU.side, 1, PAPER[4]);
  }
  text(c, 'Settings', r.x + MENU.side, M.set + 5, CLAY[1]);
  M.items.forEach((it, i) => {
    if (it.kind === 'button') { button(c, it, it.label, hot === it.id || at === i); return; }
    if (at === i || hot === it.id) rect(c, it.x - 3, it.y - 2, it.w + 6, it.h, PAPER[5]);
    text(c, it.label, it.x, it.y, INK[1]);
    if (it.kind === 'toggle') toggle(c, it.x + it.w - 20, it.y - 1, settings[it.id]);
    else {
      const v = it.id === 'uiSize' ? (settings.uiSize + 1) / 2 : settings[it.id];
      bar(c, { x: it.track.x, y: it.y + 1, w: it.track.w, h: 5 }, [[Math.round(it.track.w * v), GOLD]]);
      knob(c, it.track.x + Math.round(it.track.w * v), it.y - 2);
    }
  });
  return M;
}
/** A hand sprite at half size inside tile s. */
function half(c, sp, s) {
  for (let j = 0; j < sp.h >> 1; j++) for (let i = 0; i < sp.w >> 1; i++) {
    const v = sp.data[j * 2 * sp.w + i * 2], x = s.x + 1 + i, y = s.y + 1 + j;
    if (v && x < s.x + s.w - 1 && y < s.y + s.h - 1) rect(c, x, y, 1, 1, c.lut[v]);
  }
}

export function winRects(W, H) {
  const r = { x: (W >> 1) - 110, y: Math.round(H * 0.22), w: 220, h: 74 };
  return { r, close: { x: (W >> 1) - 50, y: r.y + 42, w: 100, h: 20 } };
}
export function drawWin(c, how, hot) {
  const R = winRects(c.w, c.h), { r } = R;
  paper(c, r, { r: 6 });
  ribbon(c, WIN_HEAD, c.w >> 1, r.y - 12, { k: textWidth(WIN_HEAD, 2) + 24 < c.w ? 2 : 1, align: 'c' });
  const face = how === 'scare' ? 'skull' : 'sun';
  wrap(WIN_HOW[how === 'scare' ? 'scare' : 'impress'], 180).forEach((l, i) => {
    text(c, l, c.w >> 1, r.y + 20 + i * LINE, INK[1], { align: 'c' });
    if (!i) { const w = textWidth(l) >> 1; icon(c, face, (c.w >> 1) - w - 14, r.y + 20); icon(c, face, (c.w >> 1) + w + 7, r.y + 20); }
  });
  button(c, R.close, 'Keep playing', hot === 'close');
  return R;
}
