// Everything of a tale that is drawn: who stands how, the scroll's beam, the bubble with what they want,
// the candle, the things to take and the ring or dotted line that shows where they go, the words they say,
// what was earned floating up, and the round marker at the view's edge for a tale that is out of sight.
// Reads the director; writes only sprites.
import { getSprite } from '../art/registry.js';
import { idx } from '../art/palette.js';
import { rgba } from '../render/buffer.js';
import { createCircle, drawArc } from '../hand/aim.js';
import { drawOutline } from '../hand/draw.js';
import { HAND } from '../hand/tunables.js';
import { PAPER, INK, GOLD, CLAY, RED, LINE, rect, round, disc, px, text, textWidth, wrap, icon, iconSize, picture } from '../ui/theme.js';
import { overlaps } from '../ui/layout.js';

const TEXT_W = 118; // px a spoken line may be wide
const BEAM = { w: 9, h: 96 };
const WAX = rgba('#f3e6c8'), WAXD = rgba('#cdb48a'), FLAME = rgba('#ffd45c'), FLAMED = rgba('#ef7d22');

export function createTaleDraw(game, director) {
  const { world, camera, display } = game;
  const circles = Array.from({ length: 4 }, createCircle);
  const c = director.stage;
  const now = () => game.clock.time + (game.motion?.enabled ? game.motion.alpha / 30 : 0);
  const at = (e) => (game.motion?.enabled ? game.motion.at(e) : e);

  // ---------------------------------------------------------------- who stands how
  function person(e, T) {
    const air = e.held || e.airborne || e.sinking, beat = Math.floor(T * 3 + e.id * 0.7), step = Math.floor(e.gait * 6);
    if (e.look === 'child') {
      const pose = air ? 'cheer' : e.dizzy > 0 ? 'cry' : e.moving ? 'walk' : e.mood === 'cry' ? 'cry' : e.mood === 'cheer' || e.mood === 'wave' ? 'cheer' : 'idle';
      return getSprite('tale-child', { pose, frame: (pose === 'walk' ? step : air ? Math.floor(T * 8) : beat) & 1, facing: e.facing });
    }
    const o = { look: e.look, facing: e.facing, pose: 'idle', frame: 0, soot: e.soot };
    if (air) { o.pose = 'flee'; o.frame = Math.floor(T * 9 + e.id) & 3; }
    else if (e.dizzy > 0) o.pose = 'dead';
    else if (e.running) { o.pose = 'flee'; o.frame = Math.floor(e.gait * 4) & 3; }
    else if (e.moving) { o.pose = 'walk'; o.frame = Math.floor(e.gait * 6) & 3; }
    else if (e.mood === 'cheer') { o.pose = 'carry'; o.frame = 1; }
    else if (e.mood === 'wave' && beat & 1) { o.pose = 'carry'; o.frame = 1; }
    return getSprite('tale-person', o);
  }
  function dress(e, T) {
    if (e.kind === 'guest') return person(e, T);
    if (e.kind === 'beast') {
      const air = e.held || e.airborne;
      const pose = air ? (e.beast === 'tale-goose' ? 'honk' : 'fly') : e.moving ? 'walk' : e.mood === 'honk' ? 'honk' : 'idle';
      return getSprite(e.beast, { pose, frame: Math.floor(air ? T * 10 : pose === 'walk' ? e.gait * 6 : T * 7) & 1, facing: e.facing, soot: e.soot });
    }
    switch (e.part) {
      case 'pin': return getSprite('tale-pin', { v: e.v, down: !!e.down && e.down.t > 0.1, side: e.side ?? 0 });
      case 'board': { const t = [...director.live, ...director.over].find((o) => o.cast.board === e); return getSprite('tale-board', { now: t?.now ?? 0, best: t?.best ?? 0 }); }
      case 'boat': return getSprite('tale-boat', { ...e.art[1], crew: e.crew, sink: e.afloat ? Math.max(1, e.sink) : 0, frame: Math.floor(T * 4) & 1 });
      case 'friend': return e.stones ? getSprite('tale-friend', { n: e.stones, hair: !!e.hair, rubble: !!e.rubble }) : null;
      default:
    }
    const [name, o] = e.art;
    if (e.turn !== undefined) return getSprite(name, { ...o, turn: Math.floor(e.turn) });
    if (e.flutter) return getSprite(name, { ...o, frame: Math.floor(T * e.flutter) & 1 });
    return getSprite(name, o);
  }

  // ---------------------------------------------------------------- pieces
  /** A soft shaft of gold standing under the scroll, brightest at the foot. */
  function beam(ctx, vx, vy, T) {
    const { buf, w, h } = ctx, sway = 0.85 + 0.15 * Math.sin(T * 2.4);
    for (let j = 0; j < BEAM.h; j++) {
      const y = vy - j;
      if (y < 0 || y >= h) continue;
      const half = BEAM.w - (j >> 5), k = (1 - j / BEAM.h) * 0.8 * sway;
      for (let i = -half; i <= half; i++) {
        const x = vx + i;
        if (x < 0 || x >= w) continue;
        const a = k * (1 - Math.abs(i) / (half + 1)), p = y * w + x, v = buf[p];
        const r = v & 255, g = (v >>> 8) & 255, b = (v >>> 16) & 255;
        buf[p] = (0xff000000 | (Math.min(255, b + 110 * a) << 16) | (Math.min(255, g + 205 * a) << 8) | Math.min(255, r + 255 * a)) >>> 0;
      }
    }
  }
  /** Paper bubble whose tail ends at (vx, vy); returns its inside's top left. */
  function bubble(ctx, vx, vy, w, h) {
    const x = Math.max(3, Math.min(ctx.w - w - 3, vx - (w >> 1))), y = Math.max(3, vy - h - 5);
    round(ctx, x + 1, y + 2, w, h, 4, 0xff000000 | (INK[0] & 0xffffff));
    round(ctx, x, y, w, h, 4, INK[1]);
    round(ctx, x + 1, y + 1, w - 2, h - 2, 3, PAPER[7]);
    rect(ctx, x + 3, y + h - 2, w - 6, 1, PAPER[5]);
    const tx = Math.max(x + 6, Math.min(x + w - 7, vx));
    for (let i = 0; i < 5; i++) { const k = 4 - i; rect(ctx, tx - k, y + h - 1 + i, k * 2 + 1, 1, INK[1]); if (k > 0) rect(ctx, tx - k + 1, y + h - 1 + i, k * 2 - 1, 1, PAPER[7]); }
    return { x, y };
  }
  function pictures(ctx, vx, vy, list) {
    const sp = list.map(([n, o]) => getSprite(n, o)), w = sp.reduce((a, s) => a + s.w + 3, -3) + 12, h = Math.max(...sp.map((s) => s.h)) + 8;
    const b = bubble(ctx, vx, vy, w, h);
    let x = b.x + 6;
    for (const s of sp) { picture(ctx, s, x, b.y + ((h - s.h) >> 1)); x += s.w + 3; }
    return { ...b, w, h };
  }
  function words(ctx, vx, vy, line) {
    const lines = wrap(line, TEXT_W), w = Math.max(...lines.map((l) => textWidth(l))) + 13, h = lines.length * LINE + 6;
    const b = bubble(ctx, vx, vy, w, h);
    lines.forEach((l, i) => text(ctx, l, b.x + 7, b.y + 5 + i * LINE, INK[1]));
    return { ...b, w, h };
  }
  /** The time left, as a candle standing on the bubble's shoulder. */
  function candle(ctx, x, foot, share, T) {
    const h = 2 + Math.round(share * 13), low = share < 0.25, flick = Math.floor(T * (low ? 12 : 6));
    rect(ctx, x - 1, foot - 1, 9, 3, INK[1]); rect(ctx, x, foot, 7, 1, GOLD[2]);
    rect(ctx, x + 1, foot - h - 1, 5, h, INK[1]); rect(ctx, x + 2, foot - h, 3, h - 1, WAX); rect(ctx, x + 4, foot - h, 1, h - 1, WAXD);
    const y = foot - h - 2;
    rect(ctx, x + 3, y, 1, 1, INK[1]);
    const lean = flick % 3 === 0 ? 1 : 0;
    rect(ctx, x + 1, y - 5, 5, 5, INK[1]); rect(ctx, x + 2 + lean, y - 7, 2, 2, INK[1]);
    rect(ctx, x + 2, y - 4, 3, 4, low ? CLAY[3] : FLAMED); rect(ctx, x + 2 + lean, y - 6, 1, 2, FLAMED); rect(ctx, x + 3, y - 3, 1, 3, FLAME);
  }
  function dots(ctx, a, b, T) {
    const lut = game.renderer.lut, ink = lut[idx('ink', 0)], lit = lut[idx('fire', 5)], n = Math.max(3, Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 1.6));
    for (let i = 0; i < n; i++) {
      const k = (i + ((T * 1.4) % 1)) / n;
      if (k < 0.08 || k > 0.86) continue;
      const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k, v = ctx.toView(x, y, world.heightAt(x, y));
      rect(ctx, v.vx - 2, v.vy - 1, 5, 4, ink); rect(ctx, v.vx - 1, v.vy, 3, 2, lit);
    }
  }
  const top = (e) => (e.sprite ? e.sprite.ay : 10) + 3;

  // ---------------------------------------------------------------- the view
  function draw(ctx) {
    const T = now();
    for (const e of c.folk) {
      if (!c.live(e)) continue;
      const s = dress(e, T);
      if (s) e.sprite = s; else delete e.sprite;
      if (e.flat) e.sortDepth = e.x + e.y - 1.2;
    }
    if (game.state.screen !== 'play') return;
    const shows = [];
    let ring = 0;
    for (const t of director.live) {
      if (t.scroll) {
        const p = at(t.scroll);
        ctx.list.push({ x: p.x, y: p.y, z: world.heightAt(p.x, p.y), id: -5, draw: (k, vx, vy) => beam(k, vx, vy, T) });
      }
      if (t.ended) continue;
      const v = t.on ? t.def.show(c, t) : {};
      shows.push([t, v]);
      if (t.def.id === 'friend') { // what is still missing, dotted
        const s = getSprite('tale-friend', { n: t.n, ghost: true });
        ctx.list.push({ x: t.x, y: t.y, z: world.heightAt(t.x, t.y), id: 1e9, sprite: s });
      }
      if (v.ring && ring < circles.length) circles[ring++].push(ctx.list, world, v.ring.x, v.ring.y, v.ring.r + Math.sin(T * 4) * 0.12, v.want === 'rain' ? 'water' : 'hand-glow', T * 0.6);
    }
    ctx.overlay((k) => {
      for (const t of director.live) if (t.scroll?.sprite) { // it keeps its own light, at night too
        const p = at(t.scroll), q = k.toView(p.x, p.y, p.z);
        k.blit(t.scroll.sprite, q.vx, q.vy, false, game.renderer.lut);
      }
      for (const [t, v] of shows) {
        // footprints, over the trees, with a gap that runs along them toward the child
        v.trail?.forEach((q, i) => {
          if ((((i - Math.floor(T * 7)) % 6) + 6) % 6 < 2) return;
          const p = k.toView(q.x, q.y, world.heightAt(q.x, q.y));
          k.blit(getSprite('tale-prints', { axis: q.axis }), p.vx, p.vy);
        });
        if (v.roll) dots(k, v.roll.from, v.roll.to, T);
        if (v.arc) {
          const dx = v.arc.to.x - v.arc.from.x, dy = v.arc.to.y - v.arc.from.y, far = Math.hypot(dx, dy) || 1, s = Math.sqrt((far * HAND.gravity) / 2);
          drawArc(k, v.arc.from.x, v.arc.from.y, world.heightAt(v.arc.from.x, v.arc.from.y) + 0.8, { vx: (dx / far) * s, vy: (dy / far) * s, vz: s }, { t: (2 * s) / HAND.gravity }, HAND.gravity, T * 0.5);
        }
        const busy = new Set((v.bubbles ?? []).map((b) => b[0]));
        for (const e of v.glow ?? []) {
          if (!c.live(e) || !e.sprite) continue;
          const p = at(e), q = k.toView(p.x, p.y, p.z);
          if (!camera.zoomEase.active && (T * 0.9) % 1 < 0.7) drawOutline(k, e, 'hand-glow', 7, game.motion?.enabled ? game.motion.item(e) : e);
          if (!busy.has(e) && !e.airborne) icon(k, 'down', q.vx - 3, q.vy - top(e) - 10 + Math.round(Math.sin(T * 5) * 1.5));
        }
        const said = (e) => director.speech.some((s) => s.e === e);
        let first = null;
        for (const [e, list] of v.bubbles ?? []) {
          if (!c.live(e) || said(e)) continue;
          const p = at(e), q = k.toView(p.x, p.y, p.z);
          if (q.vx < -20 || q.vx > k.w + 20 || q.vy < 0 || q.vy > k.h + 40) continue;
          const b = pictures(k, q.vx, q.vy - top(e) + 1, list);
          if (e === director.teller(t)) first = b;
        }
        const who = director.teller(t);
        if (t.on && Number.isFinite(t.total) && who) {
          const p = at(who), q = k.toView(p.x, p.y, p.z), line = director.speech.find((s) => s.e === who);
          if (first) candle(k, first.x + first.w + 3, first.y + first.h - 2, Math.max(0, t.left / t.total), T);
          else if (!line && q.vx > 0 && q.vx < k.w && q.vy > 0 && q.vy < k.h) candle(k, q.vx + 9, q.vy, Math.max(0, t.left / t.total), T);
        }
      }
      for (const s of director.speech) {
        const p = at(s.e), q = k.toView(p.x, p.y, p.z);
        if (q.vx > -10 && q.vx < k.w + 10 && q.vy > 0 && q.vy < k.h + 40) words(k, q.vx, q.vy - top(s.e) + 1, s.line);
      }
      for (const f of director.floats) {
        if (f.lag > 0) continue;
        const q = k.toView(f.x, f.y, f.z), y = q.vy - 58 - f.row * 17 - Math.round(20 * (1 - (1 - Math.min(1, f.t / 1.6)) ** 2)), w = textWidth(f.text, 2);
        if (f.t > 2 && Math.floor(f.t * 16) & 1) continue; // blinks out
        const iw = f.icon ? 11 : 0, x = q.vx - ((w + iw) >> 1);
        if (f.icon === 'flame' || f.icon === 'person') icon(k, f.icon, x, y + 3); else if (f.icon) picture(k, getSprite(f.icon), x, y + 3);
        text(k, f.text, x + iw, y, f.icon ? GOLD[3] : PAPER[7], { k: 2, outline: INK[0] });
      }
    });
  }

  // ---------------------------------------------------------------- markers on the interface layer
  const R = 12;
  /** A round marker for each tale out of sight, on the line to it: [{ id, rect, dx, dy, pic, share }]. */
  function badges(L, layer) {
    const out = [], box = { x0: 24, x1: L.W - 24, y0: L.goal.y + L.goal.h + 20, y1: L.miracles.y - 26 };
    const taken = [...L.edges.map((e) => e.rect), ...['lamb', 'crow'].flatMap((w) => (L.advice[w] ? [L.advice[w].face, L.advice[w].box] : [])), L.want, L.giant].filter(Boolean);
    for (const t of director.live) {
      if (t.ended) continue;
      const f = director.focus(t), v = camera.worldToView(f.x, f.y, f.z ?? world.heightAt(f.x, f.y));
      if (v.sx > 6 && v.sx < display.w - 6 && v.sy > 10 && v.sy < display.h - 4) continue;
      const p = layer.fromView(display, v.sx, v.sy), mx = L.W / 2, my = L.H / 2, dx = p.x - mx, dy = p.y - my;
      const k = Math.min(dx > 0 ? (box.x1 - mx) / dx : dx < 0 ? (box.x0 - mx) / dx : Infinity, dy > 0 ? (box.y1 - my) / dy : dy < 0 ? (box.y0 - my) / dy : Infinity);
      const r = { x: Math.round(mx + dx * k) - R, y: Math.round(my + dy * k) - R, w: 2 * R + 1, h: 2 * R + 1 };
      // slides clear of whatever is there already: down while there is room, else up
      const y0 = r.y, hit = () => taken.some((o) => overlaps(o, r));
      while (hit() && r.y < box.y1) r.y += 3;
      if (hit()) for (r.y = y0; hit() && r.y > box.y0 - R;) r.y -= 3;
      taken.push(r);
      const len = Math.hypot(dx, dy) || 1;
      out.push({ id: t.id, rect: r, dx: Math.round((dx / len) * 8) / 8, dy: Math.round((dy / len) * 8) / 8, pic: t.on ? t.def.mark : ['tale-scroll', {}], share: t.on && Number.isFinite(t.total) ? Math.max(0, Math.round((t.left / t.total) * 16) / 16) : 1 });
    }
    return out;
  }
  function paintBadge(k, b, hot) {
    const cx = b.rect.x + R, cy = b.rect.y + R;
    // the point toward the tale
    for (let i = 0; i < 7; i++) { const w = Math.max(0, 5 - i), x = cx + b.dx * (R + i - 1), y = cy + b.dy * (R + i - 1); disc(k, Math.round(x), Math.round(y), w >> 1, INK[1]); }
    disc(k, cx + 1, cy + 2, R, 0x73000000);
    disc(k, cx, cy, R, INK[1]);
    // the ring round it is the candle: it burns down clockwise
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const d = Math.hypot(x, y);
      if (d > R - 0.6 || d < R - 3.4) continue;
      const a = (Math.atan2(x, -y) / (Math.PI * 2) + 1) % 1;
      px(k, cx + x, cy + y, a <= b.share ? (b.share < 0.25 ? RED[2] : GOLD[2]) : PAPER[2]);
    }
    disc(k, cx, cy, R - 4, hot ? PAPER[4] : PAPER[7]);
    const s = getSprite(...b.pic), w = Math.min(s.w, 15), h = Math.min(s.h, 15);
    picture(k, s, cx - (w >> 1), cy - (h >> 1), [(s.w - w) >> 1, (s.h - h) >> 1, w, h]);
  }
  return { draw, badges, paintBadge };
}
