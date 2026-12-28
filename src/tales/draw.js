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
import { freeView, panels, under } from './frame.js';
import { PAPER, INK, GOLD, CLAY, RED, LINE, rect, round, disc, px, text, textWidth, wrap, icon, iconSize, picture } from '../ui/theme.js';

/** Where a bubble may move to uncover something: share of its width to a side, px up. */
const ASIDE = [0, 14, 28, 42].flatMap((up) => [[0, up], [0.4, up], [-0.4, up]]);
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
    else if (e.dizzy > 1.2) o.pose = 'dead';
    else if (e.dizzy > 0) { o.pose = 'dizzy'; o.frame = beat & 3; }
    else if (e.running) { o.pose = 'flee'; o.frame = Math.floor(e.gait * 4) & 3; }
    else if (e.moving) { o.pose = 'walk'; o.frame = Math.floor(e.gait * 6) & 3; }
    else if (e.mood === 'cheer') { o.pose = 'cheer'; o.frame = beat & 1; }
    else if (e.mood === 'wave' || e.mood === 'point' || e.mood === 'angry') { o.pose = e.mood; o.frame = beat & 3; }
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
  /** A round of soft light on the ground, in flat rings like the lamps' (src/render/light.js). */
  function glow({ buf, w, h }, vx, vy, lamps) {
    for (let j = -10; j <= 10; j++) for (let i = -20; i <= 20; i++) {
      const n = Math.ceil((1 - Math.hypot(i / 20, j / 10)) * 4), x = vx + i, y = vy + j;
      if (n <= 0 || x < 0 || y < 0 || x >= w || y >= h) continue;
      const p = y * w + x, v = buf[p], a = n * lamps;
      buf[p] = (0xff000000 | (Math.min(255, ((v >>> 16) & 255) + 7 * a) << 16) | (Math.min(255, ((v >>> 8) & 255) + 21 * a) << 8) | Math.min(255, (v & 255) + 30 * a)) >>> 0;
    }
  }
  // Bubbles are drawn into a small sheet first and put on the view in whole steps, so letters and
  // pictures keep their size on screen when the player zooms all the way out.
  let sheet = { buf: new Uint32Array(0), w: 0, h: 0 };
  function onSheet(ctx, w, h, k, paint, x0, y0) {
    if (sheet.buf.length < w * h) sheet.buf = new Uint32Array(w * h);
    sheet.buf.fill(0, 0, w * h);
    sheet.w = w; sheet.h = h; sheet.lut = ctx.lut;
    paint(sheet);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = sheet.buf[y * w + x]; if (v) rect(ctx, x0 + x * k, y0 + y * k, k, k, v); }
  }
  let cover = []; // the panels, this frame
  /** Is the head of somebody drawn at view point q out of sight: past the view's edge or under a panel? */
  const hidden = (e, q, k) => { const y = q.vy - (e.sprite?.ay ?? 10) / 2; return q.vx < 2 || q.vx > k.w - 2 || y < 2 || y > k.h - 2 || under({ x0: q.vx - 2, x1: q.vx + 2, y0: y - 2, y1: y + 2 }, cover); };
  let free = { x0: 2, y0: 2, x1: 0, y1: 0 }; // the part of the view no panel covers, this frame
  const zoom = () => (display.scale <= 2 ? 2 : 1);
  const WICK = 14, OVER = 12, TAIL = 6; // room for the candle: beside and above the paper; and for the tail
  /** A paper bubble w x h whose tail ends at (vx, vy), with `paint(c, x, y)` for its inside and the candle
   * on its shoulder when `share` is given. It moves aside, tail in place, to uncover what `avoid` lists. */
  function bubble(ctx, vx, vy, w, h, paint, { share = null, T = 0, avoid = [] } = {}) {
    const k = zoom(), W = w + (share === null ? 2 : WICK), H = OVER + h + TAIL;
    const place = (dx, up) => {
      const tail = Math.max(7, Math.min(w - 8, Math.round(w / 2 - dx)));
      const x = Math.max(free.x0, Math.min(free.x1 - W * k, vx - tail * k)), y = Math.max(free.y0 - OVER * k, Math.min(free.y1 - H * k, vy - H * k - up));
      // no room over the head: the bubble stands beside it instead, on a short line
      if (vy - (y + H * k) < -8) {
        const right = vx + 16 * k + W * k < free.x1;
        return { x: right ? vx + 16 * k : Math.max(2, vx - 16 * k - W * k), y, tail: 0, up: 0, side: right ? 1 : -1 };
      }
      return { x, y, tail: Math.max(5, Math.min(w - 6, Math.round((vx - x) / k))), up: vy - H * k - y };
    };
    let best = null, bad = Infinity;
    for (const [dx, up] of avoid.length || cover.length ? ASIDE : [[0, 0]]) {
      const p = place(dx * w, up * k);
      let cost = up * 2 + Math.abs(dx) * 20;
      for (const r of avoid) cost += Math.max(0, Math.min(p.x + W * k, r.x1) - Math.max(p.x, r.x0)) * Math.max(0, Math.min(p.y + (OVER + h) * k, r.y1) - Math.max(p.y + OVER * k, r.y0));
      for (const r of cover) cost += 2 * Math.max(0, Math.min(p.x + W * k, r.x1) - Math.max(p.x, r.x0)) * Math.max(0, Math.min(p.y + H * k, r.y1) - Math.max(p.y + OVER * k, r.y0));
      if (cost < bad) { bad = cost; best = p; }
    }
    const { x, y, tail } = best;
    ctx.keep?.push([x, y + OVER * k, x + W * k, y + H * k]);
    onSheet(ctx, W, H, k, (c) => {
      const y0 = OVER;
      round(c, 1, y0 + 2, w, h, 4, INK[0]);
      round(c, 0, y0, w, h, 4, INK[1]);
      round(c, 1, y0 + 1, w - 2, h - 2, 3, PAPER[7]);
      rect(c, 3, y0 + h - 2, w - 6, 1, PAPER[5]);
      if (tail) for (let i = 0; i < 5; i++) { const q = 4 - i; rect(c, tail - q, y0 + h - 1 + i, q * 2 + 1, 1, INK[1]); if (q > 0) rect(c, tail - q + 1, y0 + h - 1 + i, q * 2 - 1, 1, PAPER[7]); }
      paint(c, 0, y0);
      if (share !== null) candle(c, w + 3, y0 + h - 2, share, T);
    }, x, y);
    if (best.side) for (let q = 5 * k; q < 16 * k; q += 4) rect(ctx, vx + q * best.side, vy + 4, 2, k, INK[1]);
    if (best.up > 0) for (let q = 0; q < best.up; q += 4) rect(ctx, vx, vy - q - 2, k, 2, INK[1]); // a lifted bubble hangs on a dotted line
  }
  function pictures(ctx, vx, vy, list, o) {
    const sp = list.map(([n, a]) => getSprite(n, a)), w = sp.reduce((a, s) => a + s.w + 3, -3) + 12, h = Math.max(...sp.map((s) => s.h)) + 8;
    bubble(ctx, vx, vy, w, h, (c, x, y) => { let q = x + 6; for (const s of sp) { picture(c, s, q, y + ((h - s.h) >> 1)); q += s.w + 3; } }, o);
  }
  function words(ctx, vx, vy, line, o) {
    const lines = wrap(line, TEXT_W), w = Math.max(...lines.map((l) => textWidth(l))) + 13, h = lines.length * LINE + 6;
    bubble(ctx, vx, vy, w, h, (c, x, y) => lines.forEach((l, i) => text(c, l, x + 7, y + 5 + i * LINE, INK[1])), o);
  }
  /** View rects of what must stay in sight in tale t while `who` speaks. */
  function scene(k, t, who) {
    const out = [];
    for (const e of Object.values(t.cast).concat(t.pins ?? [], game.systems.creature?.entity ?? [])) {
      if (!e || !(e.kind === 'creature' ? Math.hypot(e.x - t.x, e.y - t.y) < 7 : c.live(e)) || !e.sprite || e === who || e.flat) continue;
      const p = at(e), q = k.toView(p.x, p.y, p.z ?? 0), s = e.sprite;
      out.push({ x0: q.vx - s.ax, y0: q.vy - s.ay, x1: q.vx - s.ax + s.w, y1: q.vy - s.ay + s.h });
    }
    return out;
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
    // after dark each of them stands in a little light of their own
    const lamps = game.renderer.light?.now?.lamps ?? 0;
    if (lamps > 0.05) for (const e of c.folk) if (e.kind === 'guest' && c.live(e) && !e.held && !e.airborne) {
      const p = at(e);
      ctx.list.push({ x: p.x, y: p.y, z: world.heightAt(p.x, p.y), id: -4, sortDepth: p.x + p.y - 0.9, draw: (k, vx, vy) => glow(k, vx, vy, lamps) });
    }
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
      if (director.live.length || director.speech.length) { free = freeView(game); cover = panels(game); }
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
          if (!busy.has(e) && !e.airborne) onSheet(k, 9, 9, zoom(), (o) => icon(o, 'down', 0, 0), q.vx - 3 * zoom(), q.vy - top(e) - 10 * zoom() + Math.round(Math.sin(T * 5) * 1.5));
        }
        const said = (e) => director.speech.some((s) => s.e === e), who = director.teller(t);
        let lit = !(t.on && Number.isFinite(t.total)); // the candle stands on the teller's bubble, else at their feet
        const share = Math.max(0, t.left / t.total);
        for (const [e, list, over] of v.bubbles ?? []) {
          if (!c.live(e) || said(e)) continue;
          const p = at(e), q = k.toView(p.x, p.y, p.z);
          if (hidden(e, q, k)) continue; // a bubble without its person points at nobody
          const tip = q.vy - top(e) + 1, roof = over ? Math.min(tip, k.toView(over.x, over.y, world.heightAt(over.x, over.y)).vy - 4) : tip;
          for (let y = roof; y < tip - 2; y += 4) rect(k, q.vx, y, zoom(), 2, INK[1]);
          pictures(k, q.vx, roof, list, { share: lit ? null : share, T, avoid: e.kind === 'guest' && !e.running ? scene(k, t, e) : [] });
          lit = true;
        }
        if (!lit && who) {
          const p = at(who), q = k.toView(p.x, p.y, p.z);
          if (!hidden(who, q, k)) onSheet(k, 12, 28, zoom(), (o) => candle(o, 1, 25, share, T), q.vx + 9, q.vy - 26 * zoom());
        }
      }
      for (const s of director.speech) {
        const p = at(s.e), q = k.toView(p.x, p.y, p.z), t = director.live.find((o) => o.id === s.e.tale);
        if (!hidden(s.e, q, k)) words(k, q.vx, q.vy - top(s.e) + 1, s.line, { avoid: t ? scene(k, t, s.e) : [] });
      }
      const k2 = zoom() === 2 ? 3 : 2, rows = Math.max(0, ...director.floats.map((f) => f.row));
      for (const f of director.floats) {
        if (f.lag > 0) continue;
        const q = k.toView(f.x, f.y, f.z), z = zoom(), talk = director.speech.some((s) => Math.hypot(at(s.e).x - f.x, at(s.e).y - f.y) < 3), y = talk ? q.vy + 14 * z + (rows - f.row) * 9 * k2 : Math.max(free.y0 + (rows - f.row) * 9 * k2, q.vy - 58 * z - f.row * 9 * k2 - z * Math.round(20 * (1 - (1 - Math.min(1, f.t / 1.6)) ** 2))), w = textWidth(f.text, k2);
        if (f.t > 2 && Math.floor(f.t * 16) & 1) continue; // blinks out
        const iw = f.icon ? 11 * z : 0, x = q.vx - ((w + iw) >> 1);
        if (f.icon) onSheet(k, 12, 12, z, (o) => { if (f.icon === 'flame' || f.icon === 'person') icon(o, f.icon, 0, 0); else picture(o, getSprite(f.icon), 0, 0); }, x, y + (k2 >> 1) * z);
        text(k, f.text, x + iw, y, f.icon ? GOLD[3] : PAPER[7], { k: k2, outline: INK[0] });
      }
    });
  }

  // ---------------------------------------------------------------- markers on the interface layer
  const R = 12;
  /** A round marker for each tale out of sight, all on one line beside the sign to the other village:
   * [{ id, rect, dx, dy (the way to it), pic, share }]. */
  const SIGN = 95; // px the sign to the other village takes
  const places = [null, null, null]; // which marker stands where, from the sign outward
  function badges(L, layer) {
    const out = [], want = [], sign = L.edges.find((e) => e.side === 'right')?.rect ?? { x: L.W - 6 - SIGN, y: L.edgeY, h: 20 }; // its room is kept while it is not there
    let x = sign.x - 12 - (2 * R + 1);
    const rival = game.systems.rival?.focus(); // the other god about its mischief gets a marker like a tale's
    for (const t of rival ? [{ id: 'rival', rival, def: { mark: ['rival-mark', {}] } }, ...director.live] : director.live) {
      if (t.ended) continue;
      const f = t.rival ?? director.focus(t), v = camera.worldToView(f.x, f.y, f.z ?? world.heightAt(f.x, f.y));
      if (v.sx > 6 && v.sx < display.w - 6 && v.sy > 10 && v.sy < display.h - 4) continue;
      want.push([t, v]);
    }
    for (let i = 0; i < places.length; i++) if (places[i] !== null && !want.some(([t]) => t.id === places[i])) places[i] = null;
    for (const [t] of want) if (!places.includes(t.id)) { const i = places.indexOf(null); if (i >= 0) places[i] = t.id; else if (t.rival) places[2] = t.id; }
    const first = x;
    for (const [t, v] of want) {
      const at = places.indexOf(t.id);
      if (at < 0) continue;
      x = first - at * (2 * R + 14);
      if (x < L.W / 2) continue;
      const p = layer.fromView(display, v.sx, v.sy), r = { x, y: sign.y + (sign.h >> 1) - R, w: 2 * R + 1, h: 2 * R + 1 };
      const dx = p.x - r.x - R, dy = p.y - r.y - R, len = Math.hypot(dx, dy) || 1;
      out.push({ id: t.id, beat: t.rival ? Math.floor(now() * 3) & 1 : 0, rect: r, dx: Math.round((dx / len) * 8) / 8, dy: Math.round((dy / len) * 8) / 8, pic: t.def.mark, share: t.on && Number.isFinite(t.total) ? Math.max(0, Math.round((t.left / t.total) * 16) / 16) : 1 });
    }
    return out;
  }
  function paintBadge(k, b, hot) {
    const cx = b.rect.x + R, cy = b.rect.y + R;
    // the point toward the tale
    for (let i = 0; i < 6; i++) disc(k, Math.round(cx + b.dx * (R + i - 1)), Math.round(cy + b.dy * (R + i - 1)), (6 - i) >> 1, INK[1]);
    disc(k, cx + 1, cy + 2, R, 0x73000000);
    disc(k, cx, cy, R + b.beat, INK[1]);
    // the ring round it is the candle: it burns down clockwise
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const d = Math.hypot(x, y);
      if (d > R - 0.6 || d < R - 3.4) continue;
      const a = (Math.atan2(x, -y) / (Math.PI * 2) + 1) % 1;
      px(k, cx + x, cy + y, a <= b.share ? (b.id === 'rival' ? RED[2 + b.beat] : b.share < 0.25 ? RED[2] : GOLD[2]) : PAPER[2]);
    }
    disc(k, cx, cy, R - 4, hot ? PAPER[4] : PAPER[7]);
    const s = getSprite(...b.pic), q = s.w <= 8 && s.h <= 9 ? 2 : 1, w = Math.min(s.w, 17), h = Math.min(s.h, 17);
    picture(k, s, cx - ((w * q) >> 1), cy - ((h * q) >> 1), [(s.w - w) >> 1, (s.h - h) >> 1, w, h], { k: q });
  }
  return { draw, badges, paintBadge };
}
