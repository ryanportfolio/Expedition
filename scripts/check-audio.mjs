// Audio checks in node, no Web Audio: the event-to-sound map, rate limiting, voice caps, distance
// attenuation, mute, the volume setting, first-gesture unlock with fake windows, and that update(dt) touches no DOM.
// Also the music as written notes (scale, range, rests, no piece twice alike) and what the camera hears.
// Synthesis itself is rendered and measured in the browser scenario (src/dev/scenarios/audio.js) and by
// scripts/render-audio.mjs.
//
//   node scripts/check-audio.mjs
//
// Exit 0 when every check passes; otherwise prints each failing check and exits 1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGame } from '../src/game.js';
import { screenToWorld } from '../src/world/iso.js';
import { SOUNDS, SOUND_IDS } from '../src/audio/sounds.js';
import { LIMITS, AUDIO } from '../src/audio/config.js';
import { AUDIO_EVENTS, mapEvent } from '../src/audio/map.js';
import { attenuate, createSoundQueue } from '../src/audio/queue.js';
import { muteFlag } from '../src/audio/player.js';
import { MODES, THEMES } from '../src/audio/themes.js';
import { compose, createScore, friendly, moodOf, pitch, REST } from '../src/audio/score.js';
import { survey } from '../src/audio/ambience.js';
import { bankOf } from '../src/audio/bank.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
let passed = 0;
function ok(cond, msg) {
  if (cond) passed++;
  else failures.push(msg);
  return !!cond;
}
function section(name, fn) {
  try { fn(); } catch (err) { failures.push(`${name}: threw ${err?.stack || err}`); }
}
const STEP = 1 / 30;

/** 16 x 16 map: x < 8 is land at height 4, x >= 8 is water (height 1, sea level 2). */
function testMap() {
  const w = 16, h = 16, n = w * h;
  const height = new Uint8Array(n), ground = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    height[y * w + x] = x < 8 ? 4 : 1;
    ground[y * w + x] = x < 8 ? 3 : 0;
  }
  return { w, h, seaLevel: 2, height, ground };
}
function newGame() {
  const game = createGame({ seed: 1, worldSize: 16 });
  game.world.loadMap(testMap());
  return game;
}
const audioOf = (game) => game.systems.audio;
/** Emit events, run one tick, return the sound ids accepted in that tick. */
function emitTick(game, list) {
  const a = audioOf(game);
  const before = a.history.length;
  for (const [type, payload] of list) game.events.emit(type, payload);
  game.tick(STEP);
  return a.history.slice(before).map((r) => r.sound);
}

// ---------------------------------------------------------------------------
section('tables', () => {
  for (const id of SOUND_IDS) {
    ok(LIMITS[id], `LIMITS has an entry for sound ${id}`);
    ok(typeof SOUNDS[id].play === 'function' && SOUNDS[id].play.length >= 2, `${id}: play(ctx, dest, params)`);
    const d0 = SOUNDS[id].duration(0), d1 = SOUNDS[id].duration(1);
    ok(d0 > 0 && d1 > 0 && d1 <= 3, `${id}: duration in (0, 3] s (got ${d0}, ${d1})`);
  }
  for (const id of Object.keys(LIMITS)) ok(SOUNDS[id], `LIMITS entry ${id} names a real sound`);
});

section('event map', () => {
  const game = newGame();
  const { world } = game;
  const villager = world.spawn('villager', { x: 3.5, y: 3.5 });
  const rockOnLand = world.spawn('rock', { x: 4.5, y: 6.5 });
  const rockInSea = world.spawn('rock', { x: 12.5, y: 6.5 });
  const giant = world.spawn('creature', { x: 5.5, y: 5.5 });
  const house = world.spawn('building', { x: 2.5, y: 9.5 });
  const cases = [
    ['grab', { entityId: rockOnLand.id, x: 4.5, y: 6.5, z: 6, vx: 0, vy: 0, vz: 0 }, ['grab-rock']],
    ['release', { entityId: rockOnLand.id, x: 4.5, y: 6.5, z: 6, vx: 8, vy: 2, vz: 1 }, ['release']],
    ['release', { entityId: rockOnLand.id, x: 4.5, y: 6.5, z: 6, vx: 0.1, vy: 0, vz: 0 }, ['set-down']],
    ['release', { entityId: villager.id, x: 3.5, y: 3.5, z: 6, vx: 0.1, vy: 0, vz: 0, thrown: false }, ['set-down', 'voice-thanks']],
    ['release', { entityId: villager.id, x: 3.5, y: 3.5, z: 6, vx: 9, vy: 0, vz: 3, thrown: true }, ['release', 'voice-wail']],
    ['release', { kind: 'orb', miracle: 'rain', x: 4, y: 4, vx: 0, vy: 0, vz: 0 }, []],
    ['grab', { entityId: villager.id }, ['grab-person']],
    ['grab', { kind: 'tree', x: 4, y: 4 }, ['uproot']],
    ['grab', { kind: 'wood', x: 4, y: 4 }, ['gather']],
    ['grab', { kind: 'orb', miracle: 'fire', x: 4, y: 4 }, ['orb-pick']],
    ['grab', { kind: 'dung', x: 4, y: 4 }, ['grab']],
    ['shake', { count: 2, kind: 'wood' }, ['shake']],
    ['tether', { creatureId: giant.id, x: 4, y: 4 }, ['tether']],
    ['pour', { buildingId: house.id, amount: 3 }, ['pour']],
    ['landed', { entityId: rockOnLand.id, speed: 9 }, ['landed-rock']],
    ['landed', { kind: 'tree', x: 4, y: 4, speed: 9 }, ['landed-tree']],
    ['landed', { kind: 'ore', x: 4, y: 4, speed: 9 }, ['landed-pile']],
    ['landed', { entityId: villager.id, speed: 9 }, ['landed-person']],
    ['landed', { entityId: house.id, speed: 9 }, ['landed']],
    ['landed', { entityId: rockInSea.id, speed: 9 }, ['splash']],
    ['landed', { entityId: rockOnLand.id, speed: 9, water: true }, ['splash']],
    ['landed', { entityId: rockOnLand.id, speed: 0.1 }, []],
    ['stroke', { creatureId: giant.id, strength: 0.7 }, ['stroke']],
    ['slap', { creatureId: giant.id, strength: 1 }, ['slap', 'giant-sad']],
    ['miracle-cast', { miracle: 'rain', x: 6, y: 6 }, ['miracle-rain']],
    ['miracle-cast', { miracle: 'fire', x: 6, y: 6 }, ['miracle-fire']],
    ['miracle-cast', { miracle: 'heal', x: 6, y: 6 }, ['miracle-heal']],
    ['miracle-cast', { miracle: 'lightning', x: 6, y: 6 }, ['miracle-lightning']],
    ['miracle-cast', { miracle: 'bounty', x: 6, y: 6 }, ['miracle-bounty']],
    ['miracle-cast', { miracle: 'meteor', x: 6, y: 6 }, ['miracle-meteor']],
    ['miracle-cast', { miracle: 'nonsense', x: 6, y: 6 }, []],
    ['heal', { x: 6, y: 6, r: 3 }, ['voice-thanks']],
    ['tree-felled', { x: 4, y: 4 }, ['tree-felled']],
    ['mine-empty', { buildingId: house.id }, ['mine-empty']],
    ['reaction', { x: 4, y: 4, mood: 'awe' }, ['voice-awe']],
    ['reaction', { x: 4, y: 4, mood: 'fear' }, ['voice-fear']],
    ['migrants-leave', { count: 3, from: 'rival', x: 4, y: 4 }, ['voice-leave']],
    ['migrants-arrive', { count: 3, x: 4, y: 4 }, ['voice-cheer']],
    ['town-want', { need: 'food' }, ['want']],
    ['landed', { entityId: house.id, speed: 7, kind: 'creature', x: 4, y: 4, by: 'ship' }, ['giant-lands']],
    ['landed', { entityId: -1, speed: 14, kind: 'rock', x: 4, y: 4, water: false, by: 'nature' }, ['lava-bomb']],
    ['building-destroyed', { kind: 'temple', x: 4, y: 4 }, ['temple-falls']],
    ['village-converted', { village: 'rival', how: 'scare' }, ['village-cowed']],
    ['belief-gain', { x: 4, y: 4, amount: 0.05, how: 'impress' }, ['belief-hearts']],
    ['belief-gain', { x: 4, y: 4, amount: 0.05, how: 'scare' }, ['belief-skulls']],
    ['belief-gain', { x: 4, y: 4, amount: 0.001, how: 'scare' }, []],
    ['child-coming', { buildingId: house.id, owner: 'player', x: 4, y: 4, in: 4.6 }, ['child-coming']],
    ['child-coming', { buildingId: house.id, owner: 'rival', x: 4, y: 4, in: 4.6 }, []],
    ['child-born', { id: villager.id, owner: 'player', x: 4, y: 4 }, ['child-born']],
    ['child-grown', { id: villager.id, owner: 'player', x: 4, y: 4 }, ['child-grown']],
    ['bucket', { buildingId: house.id, x: 3, y: 3, z: 4, tx: 4, ty: 4 }, ['bucket']],
    ['villager-saved', { id: villager.id, x: 4, y: 4 }, ['voice-thanks']],
    ['giant-grow', { size: 1 }, ['giant-grow']],
    ['feast', { x: 4, y: 4, how: 'awe' }, ['feast']],
    ['feast', { x: 4, y: 4, how: 'fear' }, ['voice-chant']],
    ['firework', { x: 4, y: 4, z: 9 }, ['firework']],
    ['nature', { kind: 'blizzard', phase: 'warn' }, ['blizzard']],
    ['nature', { kind: 'dryWind', phase: 'warn' }, ['dryWind']],
    ['nature', { kind: 'eruption', phase: 'warn' }, ['volcano-warn']],
    ['nature', { kind: 'eruption', phase: 'on' }, ['volcano-roar']],
    ['nature', { kind: 'blizzard', phase: 'on' }, []],
    ['nature', { kind: 'blizzard', phase: 'over' }, ['storm-over']],
    ['ship-plank', { x: 4, y: 4 }, ['pour']],
    ...['ship-begin', 'ship-stage', 'ship-ready', 'ship-bell', 'ship-call', 'aboard'].map((n) => [n, { x: 4, y: 4, stage: 1, count: 1 }, [n]]),
    ...['ship-sail', 'island-reached', 'landed-ashore'].map((n) => [n, { x: 4, y: 4, island: 1 }, [n]]),
    ['miracle-fizzle', { miracle: 'rain', x: 6, y: 6, cost: 15, power: 3 }, ['miracle-fizzle']],
    ['building-destroyed', { buildingId: house.id, kind: 'house' }, ['building-destroyed']],
    ['building-placed', { buildingId: house.id, kind: 'house' }, ['building-placed']],
    ['building-complete', { buildingId: house.id, kind: 'house', owner: 'player' }, ['building-complete', 'voice-cheer']],
    ['building-complete', { buildingId: house.id, kind: 'house', owner: 'rival' }, ['building-complete']],
    ['villager-died', { id: villager.id, cause: 'thrown' }, ['villager-died']],
    ['villager-died', { id: 99999, cause: 'gone' }, ['villager-died']],
    ['act', { actor: 'creature', verb: 'haul', x: 4, y: 4 }, ['giant-grunt']],
    ['village-converted', { village: 'rival' }, ['village-converted']],
    ['tale-open', { id: 'sheep', x: 6, y: 6 }, ['tale-open']],
    ['giant-skill', { key: 'water:field', x: 6, y: 6 }, ['giant-grow']],
    ['giant-habit', { habit: 'dawn', x: 6, y: 6 }, ['giant-grunt']],
    ['giant-five', { x: 6, y: 6 }, ['giant-five']],
    ['giant-gift', { x: 6, y: 6 }, ['tale-open']],
    ['giant-cairn', { n: 2, x: 6, y: 6 }, ['tale-pin']],
    ['mighty', { x: 6, y: 6 }, ['mighty', 'belief-hearts']],
    ['delight', { what: 'song', x: 6, y: 6, r: 6 }, ['voice-cheer', 'belief-hearts']],
    ['record-harvest', { x: 6, y: 6, amount: 300 }, ['voice-cheer']],
    ['tale-done', { id: 'sheep', kind: 'kind', x: 6, y: 6 }, ['tale-done']],
    ['tale-honk', { x: 6, y: 6 }, ['tale-honk']],
    ['tale-pin', { x: 6, y: 6 }, ['tale-pin']],
    ['need-open', { id: 1, kind: 'dry', side: 'kind', x: 6, y: 6 }, ['need-open']],
    ['need-met', { id: 1, kind: 'dry', side: 'kind', x: 6, y: 6, by: 'rain' }, ['need-met']],
    ['need-met', { id: 2, kind: 'march', side: 'cruel', x: 6, y: 6, by: 'fire' }, ['need-met-cruel']],
    ['need-over', { id: 1, kind: 'dry', side: 'kind', x: 6, y: 6 }, ['need-over']],
    ['rival-lure', { count: 2 }, ['rival-lure']],
    ...[['begins', 'great-begins'], ['won', 'great-won'], ['lost', 'great-lost']].map(([how, sound]) => ['rival-great', { what: 'big', how, x: 6, y: 6 }, [sound]]),
    ['rival-come', { x: 6, y: 6, prank: 'sack' }, ['rival-come']],
    ['rival-beaten', { x: 6, y: 6, how: 'swat' }, ['rival-beaten']],
    ['rival-away', { x: 6, y: 6, what: 'sack' }, ['rival-laugh']],
    ...[['grumble', 'rival-grumble'], ['yelp', 'rival-yelp'], ['bonk', 'rival-bonk'], ['snap', 'rival-snap'], ['tug', 'rival-tug'], ['bolt', 'rival-zap'], ['frog', 'rival-frog'], ['baa', 'rival-baa'], ['squeeze', 'rival-squeeze'], ['bow', 'rival-bow'], ['help', 'voice-wail'], ['creak', 'rival-creak'], ['pump', 'rival-pump'], ['leak', 'rival-leak'], ['boing', 'rival-boing'], ['raspberry', 'rival-raspberry'], ['whoosh', 'mighty']]
      .map(([what, sound]) => ['rival-act', { x: 6, y: 6, what }, [sound]]),
    ['rival-act', { x: 6, y: 6, what: 'nonsense' }, []],
    ['miracle-caught', { x: 6, y: 6, miracle: 'rain' }, ['miracle-rain', 'rival-snap']],
    ['worship-back', { x: 6, y: 6, amount: 6 }, ['belief-hearts']],
    ['belief-lost', { x: 6, y: 6, amount: 0.02 }, ['belief-lost']],
    ['act', { actor: 'player', verb: 'throw' }, []],
  ];
  const seen = new Set();
  for (const [type, payload, want] of cases) {
    game.tick(6); // one long tick: every rate limit and voice from earlier cases has cleared
    const got = emitTick(game, [[type, payload]]);
    ok(JSON.stringify(got) === JSON.stringify(want), `${type} ${JSON.stringify(payload)} -> ${JSON.stringify(want)} (got ${JSON.stringify(got)})`);
    for (const s of got) seen.add(s);
  }
  // no event: the motion layer and the giant's footfalls call hit(), the system watches the hand and the giant
  const byHand = ['hover', 'swing', 'giant-snore', 'revel'], drawn = ['chop', 'hammer', 'pick', 'giant-step', 'pond'];
  for (const id of drawn) { game.tick(1); audioOf(game).hit(id, 4, 4); game.tick(STEP); ok(audioOf(game).history.at(-1).sound === id, `hit('${id}') is heard`); }
  for (const id of SOUND_IDS) ok(seen.has(id) || drawn.includes(id) || byHand.includes(id), `sound ${id} is reachable from some event`);
  for (const type of AUDIO_EVENTS) ok(cases.some(([t, , w]) => t === type && w.length), `event ${type} has a sound`);

  // positions: entity lookup and explicit x/y
  const c1 = mapEvent('stroke', { creatureId: giant.id, strength: 0.5 }, world);
  ok(c1.positional && c1.x === giant.x && c1.y === giant.y, 'stroke is placed at the creature');
  const c2 = mapEvent('villager-died', { id: 99999 }, world);
  ok(!c2.positional, 'a death with no entity and no x/y is heard unplaced (full volume)');
  ok(!mapEvent('village-converted', {}, world).positional, 'village conversion is not attenuated by distance');
  ok(mapEvent('landed', null, world) === null && mapEvent('release', undefined, world) === null, 'null payloads make no sound and do not throw');

  // speed scaling
  const softly = mapEvent('landed', { x: 4, y: 4, kind: 'villager', speed: 10.4, soft: true }, world), hard1 = mapEvent('landed', { x: 4, y: 4, kind: 'villager', speed: 10.4 }, world);
  ok(softly.intensity < 0.2 && hard1.intensity > 0.8, 'somebody put down gently does not land like somebody thrown');
  const slow = mapEvent('release', { x: 4, y: 4, vx: 2, vy: 0, vz: 0 }, world);
  const fast = mapEvent('release', { x: 4, y: 4, vx: 30, vy: 0, vz: 0 }, world);
  ok(slow.gain < fast.gain && slow.intensity < fast.intensity && fast.intensity === 1, `whoosh scales with speed (gain ${slow.gain.toFixed(2)} < ${fast.gain.toFixed(2)}, intensity capped at 1)`);
  ok(SOUNDS.release.duration(slow.intensity) < SOUNDS.release.duration(fast.intensity), 'faster whoosh lasts longer');
  const soft = mapEvent('landed', { x: 4, y: 4, speed: 2 }, world);
  const hard = mapEvent('landed', { x: 4, y: 4, speed: 12 }, world);
  ok(soft.gain < hard.gain, 'thud scales with speed');
});

section('rate limiting: 20 landed in one tick', () => {
  const game = newGame();
  const rock = game.world.spawn('rock', { x: 4.5, y: 4.5 });
  game.tick(STEP);
  const burst = Array.from({ length: 20 }, (_, i) => ['landed', { entityId: rock.id, speed: 2 + (i === 13 ? 9 : i % 5) }]);
  const a = audioOf(game);
  const req0 = a.stats.requested;
  const got = emitTick(game, burst);
  ok(got.length === 1 && got[0] === 'landed-rock', `one thud from a 20-event burst in one tick (got ${got.length})`);
  ok(a.stats.requested - req0 === 20, '20 requests counted');
  const r = a.history[a.history.length - 1];
  ok(Math.abs(r.intensity - 11 / AUDIO.fullSpeed) < 1e-9, `the loudest landing wins (intensity ${r.intensity.toFixed(3)})`);
  ok(a.queue.voiceCount('landed-rock') === 1, 'one landed voice live');
});

section('rate limiting: 20 landed over 20 ticks', () => {
  const game = newGame();
  const rock = game.world.spawn('rock', { x: 4.5, y: 4.5 });
  const a = audioOf(game);
  const lim = LIMITS['landed-rock'];
  const times = [];
  let maxLive = 0;
  for (let i = 0; i < 20; i++) {
    game.events.emit('landed', { entityId: rock.id, speed: 10 });
    game.tick(STEP);
    for (const h of a.history) if (h.tick === a.queue.ticks) times.push(h.time);
    maxLive = Math.max(maxLive, a.queue.voiceCount('landed-rock'));
  }
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  ok(times.length >= 2 && times.length < 20, `burst thinned (${times.length} of 20 played)`);
  ok(gaps.every((g) => g >= lim.minInterval - 1e-9), `every gap >= minInterval ${lim.minInterval}s (min gap ${Math.min(...gaps).toFixed(3)})`);
  ok(maxLive <= lim.maxVoices, `live landed voices <= ${lim.maxVoices} (max ${maxLive})`);
  ok(maxLive === lim.maxVoices && a.stats.voices > 0, `voice cap reached and enforced (${a.stats.voices} dropped for voices)`);
  // after the sounds end, voices free up
  game.tick(1.5);
  ok(a.queue.voiceCount('landed-rock') === 0, 'voices free once their sounds end');
});

section('total voice cap', () => {
  const q = createSoundQueue();
  const all = SOUND_IDS.map((sound) => ({ sound, gain: 1, intensity: 1, positional: false, x: 0, y: 0, z: 0 }));
  for (let i = 0; i < 4; i++) {
    for (const c of all) q.push({ ...c });
    q.update(0.3, null);
    ok(q.voiceCount() <= AUDIO.maxVoicesTotal, `round ${i}: live voices ${q.voiceCount()} <= ${AUDIO.maxVoicesTotal}`);
  }
  { // details stop short of the cap, so a miracle always finds room
    const r = createSoundQueue(), names = SOUND_IDS.filter((id) => LIMITS[id].small);
    for (let i = 0; i < 6; i++) { for (const sound of names) r.push({ sound, gain: 1, intensity: 1, positional: false, delay: 1 }); r.update(0.1, null); }
    ok(r.voiceCount() === AUDIO.maxVoicesTotal - AUDIO.reserve, `small sounds leave ${AUDIO.reserve} places free (${r.voiceCount()} live)`);
    r.push({ sound: 'miracle-fire', gain: 1, intensity: 1, positional: false });
    r.update(STEP, null);
    ok(r.voiceCount('miracle-fire') === 1, 'a miracle is heard over a full house of details');
    ok(new Set(r.history.map((h) => h.seed)).size === r.history.length, 'every play has its own seed');
  }
  ok(q.stats.totalVoices > 0, `total cap dropped requests (${q.stats.totalVoices})`);
  ok(q.queue.length <= AUDIO.maxQueue && q.history.length <= AUDIO.maxHistory, 'queue and history stay bounded');
});

section('distance attenuation', () => {
  const view = { cx: 1000, cy: 400, halfW: 320, halfH: 180 };
  const at = (nx, ny) => {
    const p = screenToWorld(view.cx + nx * view.halfW, view.cy + ny * view.halfH, 0);
    return { positional: true, x: p.x, y: p.y, z: 0 };
  };
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  ok(near(attenuate(at(0, 0), view).factor, 1), 'center: full volume');
  ok(near(attenuate(at(0.99, -0.99), view).factor, 1), 'on screen corner: full volume');
  const mid = (AUDIO.inner + AUDIO.outer) / 2;
  ok(near(attenuate(at(mid, 0), view).factor, 0.5), `halfway between inner and outer: 0.5 (got ${attenuate(at(mid, 0), view).factor})`);
  ok(near(attenuate(at(0, -mid), view).factor, 0.5), 'vertical distance uses the half height');
  ok(attenuate(at(AUDIO.outer + 0.1, 0), view).factor === 0, 'past outer: silent');
  ok(attenuate(at(1, 0), view).pan > 0 && attenuate(at(-1, 0), view).pan < 0 && near(attenuate(at(4, 0), view).pan, AUDIO.panWidth), 'pan follows screen x, clamped');
  ok(near(attenuate({ positional: false }, view).factor, 1), 'unplaced sounds ignore distance');
  ok(near(attenuate(at(9, 9), null).factor, 1), 'no view: full volume');
  const f1 = attenuate(at(1.2, 0), view).factor, f2 = attenuate(at(1.8, 0), view).factor, f3 = attenuate(at(2.3, 0), view).factor;
  ok(f1 > f2 && f2 > f3 && f3 > 0, `monotone fade (${f1.toFixed(2)} > ${f2.toFixed(2)} > ${f3.toFixed(2)})`);

  // through the system: real display and camera
  const game = newGame();
  game.display.setDevice(1920, 1080, 1);
  game.camera.centerOn(4, 4, 4);
  const a = audioOf(game);
  const v = a.view();
  ok(v && v.halfW === 320 && v.halfH === 180, `system view = 640x360 game px (got ${v && v.halfW * 2}x${v && v.halfH * 2})`);
  game.tick(1);
  const placed = (nx) => { const p = screenToWorld(v.cx + nx * v.halfW, v.cy, 4); return { x: p.x, y: p.y, z: 4 }; };
  const before = a.stats.distance;
  const near1 = emitTick(game, [['miracle-cast', { miracle: 'heal', ...placed(0.2) }]]);
  game.tick(1);
  const far = emitTick(game, [['miracle-cast', { miracle: 'heal', ...placed(3) }]]);
  game.tick(1);
  const fading = emitTick(game, [['miracle-cast', { miracle: 'heal', ...placed(2) }]]);
  ok(near1.length === 1 && far.length === 0 && fading.length === 1, 'on-screen plays, far off-screen skipped, near off-screen plays');
  ok(a.stats.distance === before + 1, 'far sound counted as a distance drop');
  ok(a.history[a.history.length - 1].gain < 0.5, `near off-screen sound is quieter (gain ${a.history[a.history.length - 1].gain.toFixed(2)})`);
});

section('music: the score', () => {
  for (const [id, T] of Object.entries(THEMES)) for (const part of ['A', 'B']) {
    const bars = T[part].tune.split('|').map((b) => b.trim().split(/\s+/).reduce((n, w) => n + +w.split(':')[1], 0));
    ok(bars.length === 8 && T[part].chords.length === 8 && bars.every((n) => n === T.bar), `${id} ${part}: 8 bars of ${T.bar} beats with 8 chords (${bars})`);
  }
  { // the feast is danced to: a step is 0.9 s, and every bar of the tune falls on one
    const steps = compose('reel', 3).chords.slice(0, 40).map((c) => c.t);
    ok(steps.every((t, i) => Math.abs(t - steps[0] - i * 0.9) < 0.002), `40 bars of the reel keep the crowd's step (${(steps[39] - steps[0]).toFixed(3)} s for 39)`);
  }
  const groups = { 'snow-day': 1, 'snow-calm': 1, 'dust-day': 1, 'dust-calm': 1, 'ash-day': 1, 'ash-calm': 1, feast: 1, kneel: 1, sea: 1, tavern: 2, evening: 2, day: 3, dawn: 2, night: 2, cruel: 2, rival: 2 };
  for (const [g, n] of Object.entries(groups)) ok(Object.values(THEMES).filter((T) => T.hour === g).length >= n, `${g} has at least ${n} themes`);
  for (const id of Object.keys(THEMES)) {
    const a = compose(id, 11, { tone: 'kind' }), b = compose(id, 12, { tone: 'kind' }), again = compose(id, 11, { tone: 'kind' });
    ok(JSON.stringify(a) === JSON.stringify(again), `${id}: a seed gives the same piece`);
    ok(JSON.stringify(a.notes) !== JSON.stringify(b.notes), `${id}: another seed plays it differently`);
    const scale = new Set(MODES[a.mode].map((s) => (a.home + s) % 12)), pitched = a.notes.filter((n) => n.midi > 0);
    ok(pitched.length > (THEMES[id].form ? 40 : 60) && pitched.every((n) => scale.has(n.midi % 12)), `${id}: every one of ${pitched.length} notes is in its scale`);
    ok(pitched.every((n) => n.midi >= 33 && n.midi <= 96), `${id}: nothing too low or shrill (${Math.min(...pitched.map((n) => n.midi))} to ${Math.max(...pitched.map((n) => n.midi))})`);
    ok(a.notes.every((n, i) => n.t >= 0 && n.len > 0 && n.vel > 0 && n.vel <= 1 && (i === 0 || n.t >= a.notes[i - 1].t)) && a.length > a.notes.at(-1).t, `${id}: notes in order, inside the piece`);
    ok(a.length > (THEMES[id].hour === 'sea' ? 15 : 40) && a.length < 200 && a.rest >= REST.min && a.rest <= REST.max, `${id}: ${a.length.toFixed(0)} s, then ${a.rest.toFixed(0)} s of rest`);
  }
  ok(pitch(60, 'major', 7) === 72 && pitch(60, 'major', -1) === 59, 'degrees wrap by octaves');
  const score = createScore(4), day = moodOf({ seconds: 300 }), ids = Array.from({ length: 12 }, () => score.next(day).id);
  ok(ids.every((id, i) => i === 0 || id !== ids[i - 1]) && new Set(ids).size >= 3, `a theme never follows itself (${ids.join(' ')})`);
  ok(moodOf({ seconds: 0 }).hour === 'evening' && moodOf({ seconds: 140 }).hour === 'night' && moodOf({ seconds: 235 }).hour === 'dawn' && day.hour === 'day' && moodOf({ seconds: 470 }).hour === 'evening', 'the music follows the hours');
  for (const sky of ['snow', 'dust', 'ash']) {
    const got = Array.from({ length: 6 }, () => score.next(moodOf({ seconds: 300, sky }))), own = got.filter((p) => THEMES[p.id].hour === `${sky}-day`);
    ok(own.length === 3 && got.every((p, i) => !i || p.id !== got[i - 1].id), `under ${sky}: every other piece is the island's own (${got.map((p) => p.id).join(' ')})`);
  }
  { // an effect is moved to a note the music agrees with
    const p = compose('lamps', 2), five = friendly(p), scale = MODES[p.mode].map((s) => (p.home + s) % 12);
    ok(five.length === 5 && five.every((n) => scale.includes(n)), 'bright effects are tuned to five notes of the scale');
  }
  ok(THEMES[score.next(moodOf({ seconds: 300, alignment: -0.8 })).id].hour === 'cruel' && THEMES[score.next(moodOf({ seconds: 300, rival: true })).id].hour === 'rival', 'a cruel god and the other village have their own themes');
  ok(moodOf({ alignment: 0 }).key === moodOf({ alignment: 0.9, seconds: 140 }).key && moodOf({ alignment: -0.9 }).key !== moodOf({}).key, 'kindness and the hour do not cut a piece short; cruelty does');
});

section('what the camera hears', () => {
  const game = newGame(), w = game.world, view = (x, y, halfW = 160) => { const p = { sx: (x - y) * 16, sy: (x + y) * 8 - 32 }; return { cx: p.sx, cy: p.sy, halfW, halfH: halfW * 0.56 }; };
  const land = survey(game, view(3, 8, 40), 0.7), shore = survey(game, view(13, 8, 40), 0.7);
  ok(land.sea.level < 0.2 && shore.sea.level > 0.6, `the sea is heard at sea (${land.sea.level.toFixed(2)} on land, ${shore.sea.level.toFixed(2)} at sea)`);
  ok(land.murmur.level === 0 && land.leaves.level === 0 && land.fire.level === 0, 'an empty field has no people, leaves or fire');
  for (let i = 0; i < 20; i++) { w.spawn('villager', { x: 5, y: 8 }); w.spawn('tree', { x: 3, y: 8 }); }
  const busy = survey(game, view(3, 8), 0.7), late = survey(game, view(3, 8), 0.3), high = survey(game, view(3, 8, 480), 0.7);
  ok(busy.murmur.level > 0.3 && busy.leaves.level > 0.1 && busy.murmur.pan > 0, `people and trees are heard, people to the right (${busy.murmur.pan.toFixed(2)})`);
  ok(late.murmur.level < busy.murmur.level && late.crickets.level > 0.3 && busy.crickets.level === 0, 'at night people quiet down and crickets start');
  ok(high.murmur.level < busy.murmur.level && high.wind.level > busy.wind.level, 'from high up: less village, more wind');
  w.spawn('building', { x: 4, y: 8, type: 'tavern', stage: 'done', hp: 1 });
  ok(survey(game, view(3, 8), 0).inn.level === 0, 'an empty tavern has no music');
  for (let i = 0; i < 3; i++) w.spawn('villager', { x: 4, y: 9, pose: i ? 'sip' : 'chat' });
  const inn = survey(game, view(3, 8), 0), innFar = survey(game, view(3, 8, 480), 0);
  ok(inn.inn.level > 0.5 && innFar.inn.level < inn.inn.level / 3 && inn.talk.length === 1, `its band is loud close by (${inn.inn.level.toFixed(2)}, ${innFar.inn.level.toFixed(2)} from high up)`);
  w.sky = 'snow';
  ok(survey(game, view(3, 8), 0.3).crickets.level === 0 && survey(game, view(3, 8), 0.7).gale.level > 0, 'no crickets in the snow, a thin wind instead');
  w.sky = null;
  w.spawn('building', { x: 3, y: 8, burning: 1 });
  ok(survey(game, view(3, 8), 0.7).fire.level > 0.3, 'a burning house crackles');
});

section('the bank', () => {
  const ctx = { sampleRate: 48000, createBuffer: (c, n, r) => ({ duration: n / r, copyToChannel() {} }) }, bank = bankOf(ctx);
  bank.want(['tak', 'bells']);
  while (!bank.has('bells')) bank.warm(20);
  ok(!bank.has('gale'), 'a storm is not built before one comes');
  bank.want(['gale']);
  for (let i = 0; i < 200 && !bank.has('gale'); i++) bank.warm(20);
  ok(bank.has('gale'), 'and is built when asked for');
  const five = [0.1, 0.5, 0.9].map((turn) => { bank.get('lute:57'); bank.get('lute:60'); bank.get('lute:63'); return bank.note('lute', 60, turn).rate.toFixed(3); });
  ok(new Set(five).size === 3, `the same note is plucked on three strings (${five.join(' ')})`);
});

section('mute and URL flag', () => {
  ok(muteFlag('?mute=1') && muteFlag('?seed=3&mute=1') && muteFlag('?mute'), '?mute=1 and ?mute mute');
  ok(!muteFlag('') && !muteFlag('?mute=0') && !muteFlag('?seed=1') && !muteFlag(undefined), 'no flag or mute=0: not muted');
  const game = newGame();
  const a = audioOf(game);
  ok(a.muted === false, 'starts unmuted');
  game.input.synth.keyDown('KeyM'); game.input.synth.keyUp('KeyM');
  ok(a.muted === true, 'KeyM mutes');
  game.input.synth.keyDown('KeyM'); game.input.synth.keyUp('KeyM');
  ok(a.muted === false, 'KeyM again unmutes');
});

section('update touches no DOM', () => {
  const names = ['window', 'document', 'location', 'AudioContext', 'webkitAudioContext', 'OfflineAudioContext', 'requestAnimationFrame', 'localStorage'];
  const saved = new Map(names.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
  const hits = [];
  for (const n of names) {
    Object.defineProperty(globalThis, n, { configurable: true, get() { hits.push(n); return undefined; } });
  }
  try {
    const game = newGame();
    game.display.setDevice(1920, 1080, 1);
    const rock = game.world.spawn('rock', { x: 4.5, y: 4.5 });
    for (let i = 0; i < 90; i++) {
      game.events.emit('landed', { entityId: rock.id, speed: 3 + (i % 7) });
      game.events.emit('grab', { entityId: rock.id, x: 4.5, y: 4.5, z: 4 });
      game.events.emit('miracle-cast', { miracle: ['rain', 'fire', 'heal', 'lightning'][i % 4], x: 5, y: 5 });
      game.events.emit('key-down', { code: i % 30 === 0 ? 'KeyM' : 'KeyQ' });
      game.tick(STEP);
    }
    ok(audioOf(game).history.length > 0, 'sounds were queued during the trapped run');
  } finally {
    for (const [n, d] of saved) {
      if (d) Object.defineProperty(globalThis, n, d);
      else delete globalThis[n];
    }
  }
  ok(hits.length === 0, `no window/document/Web Audio access from create + update (got ${[...new Set(hits)].join(', ') || 'none'})`);
});

section('no Math.random, no audio files', () => {
  const files = ['src/systems/audio.js', ...fs.readdirSync(path.join(root, 'src/audio')).map((f) => `src/audio/${f}`)];
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    ok(!/Math\.random/.test(text), `${f}: no Math.random`);
    ok(!/\.(wav|mp3|ogg|flac|m4a)\b|data:audio/i.test(text), `${f}: no audio files or data URLs`);
  }
  const audioFiles = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(wav|mp3|ogg|flac|m4a|aac|opus)$/i.test(e.name)) audioFiles.push(p); } };
  walk(path.join(root, 'src'));
  ok(audioFiles.length === 0, `no audio files under src/ (${audioFiles.join(', ') || 'none'})`);
});

section('determinism', () => {
  const run = () => {
    const game = newGame();
    game.display.setDevice(1280, 720, 1);
    game.camera.centerOn(6, 6, 4);
    const rock = game.world.spawn('rock', { x: 4.5, y: 4.5 });
    for (let i = 0; i < 60; i++) {
      if (i % 2 === 0) game.events.emit('landed', { entityId: rock.id, speed: (i * 7) % 13 });
      if (i % 9 === 0) game.events.emit('miracle-cast', { miracle: 'lightning', x: (i * 3) % 16, y: 4 });
      game.tick(STEP);
    }
    return JSON.stringify(audioOf(game).history);
  };
  ok(run() === run(), 'same events -> same queued requests');
});

section('draw without Web Audio never throws', () => {
  // node: no window at all
  const g1 = newGame();
  g1.events.emit('village-converted', {});
  g1.tick(STEP);
  let threw = null;
  try { g1.systems.audio.draw({}); } catch (err) { threw = err; }
  ok(!threw, `draw in node does not throw (${threw})`);
  ok(g1.systems.audio.queue.queue.length === 0, 'draw drains the queue even with nowhere to play it');

  const fakeWindow = (search, AC) => {
    const listeners = {};
    return {
      listeners,
      location: { search },
      AudioContext: AC,
      addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
      removeEventListener(type, fn) { listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn); },
      fire(type) { for (const fn of [...(listeners[type] ?? [])]) fn({ type }); },
    };
  };
  const withWindow = (w, fn) => {
    const prev = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: w, writable: true });
    try { fn(); } finally { if (prev) Object.defineProperty(globalThis, 'window', prev); else delete globalThis.window; }
  };

  // window without Web Audio, ?mute=1
  withWindow(fakeWindow('?mute=1', undefined), () => {
    const w = globalThis.window;
    const g = newGame();
    let err = null;
    try {
      g.systems.audio.draw({});
      ok(g.systems.audio.muted === true, '?mute=1 mutes on the first frame');
      w.fire('pointerdown');
      g.events.emit('grab', { x: 2, y: 2 });
      g.tick(STEP);
      g.systems.audio.draw({});
    } catch (e) { err = e; }
    ok(!err, `no Web Audio: gesture and draw do not throw (${err})`);
    ok(g.systems.audio.player.unavailable === true && !g.systems.audio.player.ctx, 'no Web Audio: player marked unavailable');
    ok((w.listeners.pointerdown ?? []).length === 0, 'gesture listeners removed once Web Audio is known missing');
  });

  // AudioContext constructor that throws
  withWindow(fakeWindow('', class { constructor() { throw new Error('blocked'); } }), () => {
    const w = globalThis.window;
    const g = newGame();
    let err = null;
    const warn = console.warn; console.warn = () => {};
    try { g.systems.audio.draw({}); w.fire('keydown'); g.systems.audio.draw({}); } catch (e) { err = e; } finally { console.warn = warn; }
    ok(!err && g.systems.audio.player.unavailable, `throwing AudioContext: no throw, player unavailable (${err})`);
  });

  // a working fake AudioContext: created only on the first gesture, once
  let made = 0;
  // like the real one, it throws on a number that is not finite
  const real = (...v) => { if (!v.every(Number.isFinite)) throw new TypeError('The provided float value is non-finite'); };
  const param = () => {
    let now = 0;
    return {
      get value() { return now; }, set value(v) { real(v); now = v; },
      setTargetAtTime(v, t, tau) { real(v, t, tau); now = v; }, cancelScheduledValues: real, setValueAtTime: real, linearRampToValueAtTime: real, exponentialRampToValueAtTime: real,
    };
  };
  const node = () => { const n = { connect() {}, disconnect() {}, start() {}, stop() {}, setPeriodicWave() {} }; for (const k of ['gain', 'pan', 'threshold', 'knee', 'ratio', 'attack', 'release', 'frequency', 'Q', 'detune', 'playbackRate']) n[k] = param(); return n; };
  const gains = [];
  class FakeAC {
    constructor() {
      made++;
      Object.assign(this, { state: 'suspended', currentTime: 0, sampleRate: 48000, destination: node() });
      for (const k of ['DynamicsCompressor', 'StereoPanner', 'WaveShaper', 'BiquadFilter', 'Convolver', 'Oscillator', 'BufferSource', 'PeriodicWave']) this[`create${k}`] = node;
    }
    createGain() { const n = node(); gains.push(n); return n; }
    createBuffer(c, length, rate) { const d = Array.from({ length: c }, () => new Float32Array(length)); return { duration: length / rate, getChannelData: (i) => d[i], copyToChannel() {} }; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
  }
  withWindow(fakeWindow('', FakeAC), () => {
    const w = globalThis.window, seenBy = {};
    w.document = { hidden: false, addEventListener(type, fn) { seenBy[type] = fn; } };
    const g = newGame(), a = g.systems.audio;
    for (let i = 0; i < 5; i++) { g.tick(STEP); a.draw({}); }
    ok(made === 0, 'no AudioContext before a user gesture');
    w.fire('pointerdown');
    w.fire('keydown');
    ok(made === 1, `one AudioContext after gestures (made ${made})`);
    a.player.warm = () => true; // the bank is built in real time; this check needs none of it
    for (let i = 0; i < 6; i++) a.draw({}); // the desk, its rooms and the music are made one a frame
    ok(a.player.ready, 'the sound is ready six frames after the first press');
    g.input.synth.keyDown('KeyM');
    a.draw({});
    ok(a.player.muted === true, 'KeyM reaches the player at frame time');
    a.setMuted(false);
    g.events.emit('building-placed', { x: 2, y: 2 });
    g.tick(STEP);
    a.draw({});
    ok(a.player.played === 1, `a sound is played once the context runs (${a.player.played})`);
    // every event once, the good news over the music, an hour of notes in every mood
    const said = [], warn = console.warn;
    console.warn = (m) => said.push(m);
    for (const type of ['migrants-arrive', 'village-converted', 'migrants-leave', 'town-want', 'reaction', 'slap', 'heal', 'feast', 'crossing', 'nature', 'ship-ready', 'ship-sail']) { g.events.emit(type, { x: 4, y: 4 }); g.tick(1); a.draw({}); }
    for (const [i, alignment] of [0, 0.8, -0.8].entries()) for (let t = 0; t < 400; t += 0.5) {
      g.state.alignment = alignment;
      a.player.ctx.currentTime = i * 400 + t;
      if (t % 40 === 20) g.events.emit('migrants-arrive', {});
      a.draw({});
    }
    console.warn = warn;
    ok(said.length === 0 && a.player.music.pieces >= 6, `music plays through every mood without an error (${a.player.music.pieces} pieces${said.length ? `, ${said[0]}` : ''})`);
    w.document.hidden = true; seenBy.visibilitychange();
    ok(a.player.ctx.state === 'suspended', 'a hidden tab is silent');
    w.document.hidden = false; seenBy.visibilitychange();
    ok(a.player.ctx.state === 'running', 'and is heard again when it comes back');
    a.player.ctx.state = 'suspended';
    w.fire('pointerdown');
    ok(a.player.ctx.state === 'running' && made === 1, 'a press wakes a context the browser stopped');
  });

  // the volume settings drive the desk: master is the first gain node made; mute still wins
  gains.length = 0;
  withWindow(fakeWindow('', FakeAC), () => {
    const g = newGame(), frame = () => g.systems.audio.draw({});
    g.settings.set('volume', 0.4);
    frame();
    globalThis.window.fire('pointerdown');
    g.systems.audio.player.warm = () => true;
    for (let i = 0; i < 6; i++) frame(); // the desk, its rooms and the music are made one a frame
    const master = gains[0].gain, song = g.systems.audio.player.mixer.song.gain;
    ok(master.value === 0.4, `the context starts at the volume setting (${master.value})`);
    g.settings.set('volume', 0.9);
    g.settings.set('music', 0);
    frame();
    ok(master.value === 0.9 && song.value === 0, `new volumes apply on the next frame (${master.value}, music ${song.value})`);
    g.systems.audio.setMuted(true);
    g.settings.set('volume', 0.5);
    frame();
    ok(master.value === 0, 'a volume change does not unmute');
    g.systems.audio.setMuted(false);
    frame();
    ok(master.value === 0.5, 'unmuting returns to the volume set meanwhile');
  });
});

// ---------------------------------------------------------------------------
if (failures.length) {
  for (const f of failures) console.log(`FAIL ${f}`);
  console.log(`check-audio: ${failures.length} failed, ${passed} passed`);
  process.exitCode = 1;
} else {
  console.log(`check-audio: all ${passed} checks passed`);
}
