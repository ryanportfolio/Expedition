// Where a tale fits on screen: the part of the view the interface leaves free, and the gentle move of the
// camera that brings a scene into it. All in view px.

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
