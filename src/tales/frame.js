// Where a tale fits on screen: the part of the view the interface leaves free, and the gentle move of the
// camera that brings a scene into it. All in view px.
import { panelRects } from '../ui/layout.js';

/** The free part { x0, y0, x1, y1 }: under the goal, over the miracles, beside what the advisors say. */
export function freeView(game) {
  const { display } = game, ui = game.systems.ui, L = ui?.layout?.(), all = { x0: 4, y0: 4, x1: display.w - 4, y1: display.h - 4 };
  if (!L || !ui.layer || !(display.w > 0) || game.state.screen !== 'play') return all;
  const at = (x, y) => ui.layer.toView(display, x, y);
  const boxes = ['lamb', 'crow'].map((w) => L.advice[w]?.box).filter(Boolean);
  const left = Math.min(L.W * 0.35, Math.max(8, ...boxes.map((b) => b.x + b.w + 6)));
  const right = L.W - 8, top = L.goal.y + L.goal.h + 5, bottom = L.miracles.y - 14;
  const a = at(left, top), b = at(right, bottom);
  return b.sx - a.sx > 120 && b.sy - a.sy > 80 ? { x0: a.sx, y0: a.sy, x1: b.sx, y1: b.sy } : all;
}

/** Glides until the box round `points` ({ x, y, up, down, side }: view px to keep round each) lies in the free
 * part. What is too big for it keeps `first` in sight. Does nothing when all of it already does. */
export function frame(game, points, first = points[0]) {
  const { camera, world, display } = game;
  if (!points.length || !(display.w > 0)) return false;
  const f = freeView(game), box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = (o, p) => {
    const v = camera.worldToView(p.x, p.y, p.z ?? world.heightAt(p.x, p.y)), side = p.side ?? 16;
    o.x0 = Math.min(o.x0, v.sx - side); o.x1 = Math.max(o.x1, v.sx + side); o.y0 = Math.min(o.y0, v.sy - (p.up ?? 16)); o.y1 = Math.max(o.y1, v.sy + (p.down ?? 10));
    return o;
  };
  for (const p of points) grow(box, p);
  if (box.x0 >= f.x0 && box.x1 <= f.x1 && box.y0 >= f.y0 && box.y1 <= f.y1) return false;
  const one = grow({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, first);
  const shift = (a, b, c, d, p, q) => { // how far the box a..b must move to sit in the middle of c..d, the part p..q always inside
    const s = (c + d - a - b) / 2;
    return b - a <= d - c ? s : Math.max(c - p, Math.min(d - q, s));
  };
  const dx = shift(box.x0, box.x1, f.x0, f.x1, one.x0, one.x1), dy = shift(box.y0, box.y1, f.y0, f.y1, one.y0, one.y1);
  // the ground point that has to come to the middle of the view
  const z = world.heightAt(first.x, first.y), sx = camera.x + display.w / 2 - dx, sy = camera.y + display.h / 2 - dy;
  const d = sx / 16, s = (sy + z * 8) / 8;
  camera.glideTo((s + d) / 2, (s - d) / 2, z);
  return true;
}

/** What the interface covers now: [{ x0, y0, x1, y1 }]. */
export function panels(game) {
  const { display } = game, ui = game.systems.ui, L = ui?.layout?.();
  if (!L || !ui.layer || !(display.w > 0) || game.state.screen !== 'play') return [];
  const say = ['lamb', 'crow'].flatMap((w) => (L.advice[w] ? [L.advice[w].face, L.advice[w].box] : []));
  return [...panelRects(L), ...L.edges.map((e) => e.rect), ...(L.tales ?? []).map((b) => b.rect), ...say].filter(Boolean).map((r) => {
    const a = ui.layer.toView(display, r.x, r.y), b = ui.layer.toView(display, r.x + r.w, r.y + r.h);
    return { x0: a.sx, y0: a.sy, x1: b.sx, y1: b.sy };
  });
}
const meets = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
export const under = (box, rects) => rects.some((r) => meets(box, r));

/** Eases the view by the shortest way that leaves none of `points` (as in frame) that are in it under a panel,
 * and pushes none out. False when all are clear, or nothing better is to be had. */
export function ease(game, points) {
  const { camera, world, display } = game, rects = panels(game);
  if (!rects.length) return false;
  const boxes = [];
  for (const p of points) {
    const v = camera.worldToView(p.x, p.y, p.z ?? world.heightAt(p.x, p.y)), side = p.side ?? 10;
    if (v.sx > 0 && v.sy > 0 && v.sx < display.w && v.sy < display.h) boxes.push({ x0: v.sx - side, x1: v.sx + side, y0: v.sy - (p.up ?? 14), y1: v.sy + (p.down ?? 4) });
  }
  const shifted = (b, dx, dy) => ({ x0: b.x0 + dx, x1: b.x1 + dx, y0: b.y0 + dy, y1: b.y1 + dy });
  const lost = (b) => b.x0 < 2 || b.y0 < 2 || b.x1 > display.w - 2 || b.y1 > display.h - 2;
  const already = boxes.map(lost);
  /** Things hidden with the view moved by (dx, dy); one pushed out of the view counts as well. */
  const cost = (dx, dy) => boxes.reduce((n, b, i) => { const q = shifted(b, dx, dy); return n + (under(q, rects) || (lost(q) && !already[i]) ? 1 : 0); }, 0);
  const start = cost(0, 0);
  if (!start) return false;
  let best = { n: start, d: 0, dx: 0, dy: 0 };
  for (let round = 0; round < 3 && best.n; round++) {
    const X = new Set([0]), Y = new Set([0]), { dx: ox, dy: oy } = best;
    for (const b of boxes) {
      const q = shifted(b, ox, oy);
      for (const r of rects) if (meets(q, r)) { X.add(r.x0 - q.x1 - 3); X.add(r.x1 - q.x0 + 3); Y.add(r.y0 - q.y1 - 3); Y.add(r.y1 - q.y0 + 3); }
    }
    for (const x of X) for (const y of Y) {
      const dx = ox + x, dy = oy + y, d = Math.hypot(dx, dy);
      if (Math.abs(dx) > display.w * 0.45 || Math.abs(dy) > display.h * 0.45) continue;
      const n = cost(dx, dy);
      if (n < best.n || (n === best.n && best.d && d < best.d)) best = { n, d, dx, dy };
    }
  }
  if (best.n >= start) return false;
  const sx = camera.x + display.w / 2 - best.dx, sy = camera.y + display.h / 2 - best.dy;
  camera.glideTo((sy / 8 + sx / 16) / 2, (sy / 8 - sx / 16) / 2, 0);
  return true;
}
