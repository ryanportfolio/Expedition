// Building sites never stall: node only. A plan that felled trees fill with all its wood gets built;
// then whole messy games (random plans, miracles at home and away, day and night) in which no site with
// everything it needs in the stores may go long without progress and no builder may stand still for a
// minute of the day. Exits 1 and prints each failing check.
//
//   node scripts/check-sites.mjs [seed ...]
import { createGame } from '../src/game.js';
import { buildIsland } from '../src/world/island.js';

const fails = [];
let passes = 0;
const check = (ok, msg) => { if (ok) passes++; else { fails.push(msg); console.log(`FAIL ${msg}`); } };
const newGame = (seed) => { const g = createGame({ seed }); g.world.loadMap(buildIsland()); g.systems.village.setup(); g.systems.creature.setup(); return g; };
const run = (g, s) => g.clock.run(Math.round(s * 30), g.tick);

{ // trees on the plot: they come down for the plan, and their timber is in it
  const g = newGame(1), vs = g.systems.village, c = g.world.sites.village;
  let at = null;
  for (let r = 3; r < 14 && !at; r++) for (let a = 0; a < 48 && !at; a++) {
    const x = Math.floor(c.x + Math.cos(a / 48 * 6.283) * r), y = Math.floor(c.y + Math.sin(a / 48 * 6.283) * r);
    if (vs.validate('field', x, y, 'player').ok && g.world.query({ kind: 'tree' }).filter((t) => Math.abs(t.x - x - 0.5) < 1.5 && Math.abs(t.y - y - 0.5) < 1.5).length >= 2) at = [x, y];
  }
  check(at, 'found a plot with trees on it');
  const b = at && g.world.get(vs.placeBlueprint('field', ...at));
  check(b && b.woodHave >= b.woodCost, `the felled trees fill the plan (${b?.woodHave} of ${b?.woodCost})`);
  g.systems.village.sim.setDay(0.6);
  run(g, 90);
  check(b?.stage === 'done', `and it is built (${b?.stage} after 90 s)`);
}

const LONG = 150; // seconds a site may wait its turn while everything it needs is there
for (const seed of process.argv.length > 2 ? process.argv.slice(2).map(Number) : [5, 3, 8]) {
  const g = newGame(seed), vs = g.systems.village, w = g.world, c = w.sites.village, r = w.sites.rival, still = new Map(), site = new Map();
  let R = seed * 7919 + 1, worst = 0, what = '', frozen = 0;
  const rnd = () => (R = (Math.imul(R, 1103515245) + 12345) >>> 0) / 4294967296;
  const place = (k) => { for (let i = 0; i < 80; i++) { const x = Math.floor(c.x + (rnd() - 0.5) * 18), y = Math.floor(c.y + (rnd() - 0.5) * 18); if (vs.validate(k, x, y, 'player').ok) return vs.placeBlueprint(k, x, y); } return null; };
  for (let t = 1; t <= 12 * 60; t++) {
    run(g, 1);
    if (t % 45 === 17) { place(['field', 'house', 'shrine', 'tavern', 'garden', 'villa', 'store', 'windmill'][Math.floor(rnd() * 8)]); if (rnd() < 0.4) place('field'); }
    if (t % 50 === 33) {
      const m = ['rain', 'heal', 'bounty', 'fire', 'lightning', 'meteor'][Math.floor(rnd() * 6)], f = w.query({ kind: 'building' }).find((b) => b.owner === 'player' && b.type === 'field');
      const at = f && ['rain', 'heal', 'bounty'].includes(m) && rnd() < 0.6 ? f : r;
      g.state.power = 100;
      g.systems.miracles.cast(m, at.x, at.y);
    }
    const st = vs.stats().player;
    for (const b of w.query({ kind: 'building' })) {
      if (b.owner !== 'player' || (b.stage !== 'blueprint' && b.stage !== 'building') || b.type === 'wonder') continue;
      const key = `${b.stage}|${b.woodHave}|${b.oreHave}|${Math.floor(b.progress)}`, p = site.get(b.id), ready = b.woodCost - b.woodHave <= st.wood && b.oreCost - b.oreHave <= st.ore;
      if (!p || p.key !== key || !ready) { site.set(b.id, { key, since: t }); continue; }
      if (t - p.since > worst) { worst = t - p.since; what = `${b.type} ${b.stage} ${b.woodHave}/${b.woodCost} wood ${b.oreHave}/${b.oreCost} ore at ${t} s`; }
    }
    for (const v of w.query({ kind: 'villager' })) {
      if (v.owner !== 'player' || v.job !== 'builder' || v.inside || v.rest || v.work || v.held) { still.delete(v.id); continue; }
      const k = `${v.x.toFixed(1)},${v.y.toFixed(1)}`, p = still.get(v.id);
      if (!p || p.k !== k) still.set(v.id, { k, since: t }); else if (t - p.since === 60) frozen++;
    }
  }
  check(worst <= LONG, `seed ${seed}: no site waits over ${LONG} s for hands (longest ${worst} s: ${what || 'none'})`);
  check(frozen === 0, `seed ${seed}: no builder stands still for a minute with nothing in hand (${frozen})`);
}
console.log(`check-sites: ${passes} passed, ${fails.length} failed`);
process.exitCode = fails.length ? 1 : 0;
