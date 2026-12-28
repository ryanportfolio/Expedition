// Renders the game's sound into WAV files, measures them and draws spectrograms. Nothing reaches the
// speakers: the browser works the sound out ahead of time (OfflineAudioContext) in a window that is
// off screen and muted. Exits 1 when a take clips or is silent.
//
//   node scripts/render-audio.mjs [--out <dir>] [--only music-day,effects] [--port 5386] [--seed 3]
//
// Takes: music-<dawn|day|evening|night|kind|cruel|rival|win|feast|kneel|sea|tavern|snow|dust|ash>,
// ambience-<day|night|shore|far|storm|blizzard|redisles|volcano|shipyard|crossing|evening>, effects (the
// daily ones in order, at one level; times in effects.json), effects-far (voyage, feast, storms, families) and ui. On request only:
// theme-<id>, one tune of src/audio/themes.js from its start, and clip-<group>: events as the game turns them into
// sound, at the game's own levels, some repeated as in play (CLIPS below; times in clip-<group>.json);
// clip-file takes its list from --events <file.json>.
// Music is rendered at full music volume, 60 s from the start of a piece.
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { launchPlacedChrome } from './lib/launch-chrome.mjs';
import { wavFile, readWav, measure, spectrogram } from './lib/wav.mjs';

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? dflt : process.argv[i + 1]; };
const out = arg('out', 'D:/CoreWise/_artifacts/Expedition/happy-loop-audio'), seed = +arg('seed', 3), port = +arg('port', 5386);
const music = {
  dawn: { seconds: 235 }, day: { seconds: 300 }, evening: {}, night: { seconds: 140 },
  kind: { alignment: 0.6 }, cruel: { alignment: -0.7 }, rival: { rival: true }, win: {}, feast: {}, kneel: {}, sea: {}, tavern: {},
  snow: { seconds: 300, sky: 'snow' }, dust: { seconds: 300, sky: 'dust' }, ash: { seconds: 300, sky: 'ash' },
};
const at = (level, pan = 0) => ({ level, pan }), off = at(0);
const scene = (o) => ({ close: 0.6, night: 0, dawn: 0, wood: 0, sheep: [], sea: off, wind: at(0.3), leaves: off, murmur: off, crickets: off, fire: off, rain: off, ...o });
const ambience = {
  day: scene({ close: 0.8, wood: 0.6, leaves: at(0.5, 0.4), murmur: at(0.6, -0.2), sheep: [{ k: 1, pan: 0.5 }] }),
  night: scene({ night: 1, wood: 0.5, leaves: at(0.3, -0.4), murmur: at(0.15), crickets: at(0.8) }),
  shore: scene({ sea: at(0.75, -0.5), leaves: at(0.1, 0.5) }),
  far: scene({ close: 0, sea: at(0.45), wind: at(0.82), leaves: at(0.1) }),
  blizzard: scene({ gale: at(1), wind: at(0.1), sky: 'snow', storm: 1 }),
  redisles: scene({ hot: at(0.4), cicadas: at(0.7), murmur: at(0.3), sky: 'dust', talk: [{ k: 1, pan: 0.3 }] }),
  volcano: scene({ rumble: at(0.8), sky: 'ash' }),
  shipyard: scene({ sea: at(0.6, 0.3), yard: { k: 1, pan: 0.2, phase: 'building' } }),
  crossing: scene({ night: 1, sea: at(0.8), wind: at(0.55), yard: { k: 0.8, pan: 0, phase: 'sea' } }),
  evening: scene({ close: 0.9, murmur: at(0.4), crickets: at(0.3), talk: [{ k: 1, pan: -0.4 }, { k: 0.8, pan: 0.5 }] }),
  storm: scene({ close: 0.8, rain: at(1, 0.2), fire: at(0.7, -0.5), murmur: at(0.4) }),
};
/** group -> [event, payload, times, s between them]. */
const act = (what, n, gap) => ['rival-act', { what }, n, gap];
const CLIPS = {
  voice: [['rival-come', {}], act('laugh', 2, 1.2), act('grumble'), act('yelp'), act('bow'), ['rival-beaten', {}], act('raspberry')],
  rope: [act('tug', 5, 0.32), act('creak', 3, 0.42), act('snap'), act('bonk'), act('splash'), act('help')],
  balloon: [act('pump', 5, 0.62), act('boing', 2, 2.2), act('leak', 3, 0.5), act('squeeze', 3, 0.5)],
  spells: [act('bolt'), act('frog', 3, 0.45), act('baa', 2, 1), ['miracle-caught', { miracle: 'rain' }], act('whoosh'), ['belief-lost', {}], ['worship-back', {}]],
  great: [['rival-great', { what: 'flame', how: 'begins' }], ['rival-lure', { count: 2 }], ['rival-great', { what: 'dare', how: 'won' }], ['rival-great', { what: 'flame', how: 'lost' }]],
  needs: [['need-open', { side: 'kind' }], ['need-met', { side: 'kind' }], ['need-over', {}], ['need-open', { side: 'cruel' }], ['need-met', { side: 'cruel' }]],
  ship: [['ship-begin', {}], ['ship-plank', {}, 3, 0.6], ['ship-stage', {}], ['ship-ready', {}], ['ship-bell', {}, 2, 2.4], ['ship-call', {}]],
  giant: [['giant-skill', {}], ['giant-habit', {}], ['giant-five', {}], ['giant-gift', {}], ['giant-cairn', {}, 3, 0.6], ['mighty', {}], ['delight', {}], ['act', {}], ['stroke', { strength: 0.8 }], ['slap', { strength: 0.8 }]],
};

if (arg('events', null)) CLIPS.file = JSON.parse(fs.readFileSync(arg('events'), 'utf8'));
const takes = [...Object.keys(music).map((k) => `music-${k}`), ...Object.keys(ambience).map((k) => `ambience-${k}`), 'effects', 'effects-far', 'ui'];
const only = arg('only', null)?.split(',') ?? takes;
for (const t of only) if (!takes.includes(t) && !t.startsWith('theme-') && !(t.startsWith('clip-') && CLIPS[t.slice(5)])) throw new Error(`unknown take ${t}; there are ${takes.join(', ')}`);

/** Runs in the page. */
async function inPage({ take, seed, mood, scene, clip }) {
  const from = (f) => import(`/src/audio/${f}.js`);
  const [{ createMixer }, { createMusic }, { moodOf, compose }, { playNote }, { createAmbience }, { bankOf }, { SOUNDS, UI_SOUNDS }, { playRequest }] =
    await Promise.all(['mixer', 'music', 'score', 'band', 'ambience', 'bank', 'sounds', 'player'].map(from));
  const [what, name] = take.split('-'), RATE = 48000, marks = [];
  let ctx;
  if (what === 'clip') {
    const { mapEvent, req } = await from('map'), world = { get: () => null, heightAt: () => 4, tile: () => ({ height: 5 }), seaLevel: 2 }, list = [];
    let t = 0.5;
    for (const [type, payload, n = 1, gap = 0] of clip) {
      marks.push({ id: payload.what ?? type, more: [payload.how, payload.side, n > 1 ? `x${n}` : ''].filter(Boolean).join(' '), t: +t.toFixed(2) });
      let end = 0;
      for (let i = 0; i < n; i++) for (const r of [type === 'act' ? req('giant-grunt', 0.45, 0.5, null, 'act') : mapEvent(type, { x: 4, y: 4, ...payload }, world)].flat()) {
        r.delay = type === 'worship-back' ? 0 : r.delay;
        list.push([r, t + i * gap]);
        end = Math.max(end, i * gap + r.delay + SOUNDS[r.sound].duration(r.intensity));
      }
      t += end + 1.1;
    }
    ctx = new OfflineAudioContext(2, Math.ceil((t + 0.5) * RATE), RATE);
    const mixer = createMixer(ctx);
    for (const id of ['rain', 'fire']) bankOf(ctx).get(id);
    list.forEach(([r, at], i) => playRequest(mixer, { ...r, seed: seed * 31 + i }, at));
  } else if (what === 'effects' || what === 'ui') {
    const list = [];
    let t = 0.3;
    const all = Object.entries(what === 'ui' ? UI_SOUNDS : SOUNDS), from = all.findIndex(([id]) => id === 'village-cowed'), to = all.findIndex(([id]) => id === 'giant-grow') + 1;
    for (const [id, def] of what === 'ui' ? all : name === 'far' ? all.slice(from, to) : [...all.slice(0, from), ...all.slice(to)]) {
      const heap = ['gather', 'pour', 'landed-pile'].includes(id), kinds = id === 'orb-pick' ? ['rain', 'fire', 'heal', 'lightning', 'bounty', 'meteor'] : heap ? ['grain', 'wood', 'ore'] : [null];
      const small = def.duration(0.7) < 0.35;
      for (const kind of kinds) for (let i = 0; i < (small ? 3 : 1); i++) {
        list.push({ id, kind, t, i });
        marks.push({ id, kind, t: +t.toFixed(2) });
        t += def.duration(0.7) + (small ? 0.12 : 0.45);
      }
    }
    ctx = new OfflineAudioContext(2, Math.ceil((t + 1) * RATE), RATE);
    const mixer = createMixer(ctx);
    for (const id of ['rain', 'fire']) bankOf(ctx).get(id); // as in play, where they are ready by then
    for (const e of list) {
      if (what === 'ui') UI_SOUNDS[e.id].play(ctx, mixer.voice(mixer.ui, { gain: 0.7 }), { seed: e.i + 1, at: e.t });
      else playRequest(mixer, { sound: e.id, gain: 0.7, intensity: 0.7, kind: e.kind, seed: e.i * 17 + 5 }, e.t);
    }
  } else {
    const seconds = 60;
    ctx = new OfflineAudioContext(2, seconds * RATE, RATE);
    const mixer = createMixer(ctx), bank = bankOf(ctx);
    if (what === 'theme') {
      const piece = compose(name, seed);
      for (const n of piece.notes) if (n.t < seconds) playNote(ctx, { dry: mixer.song, room: mixer.songRoom }, n, n.t);
      marks.push({ id: name, length: piece.length });
    } else if (what === 'music') {
      const m = createMusic(mixer, { seed, firstAt: 0.2 });
      if (name === 'win') m.win(0, moodOf({}));
      if (['feast', 'kneel', 'sea', 'tavern'].includes(name)) m.play(name, 0, moodOf({}));
      for (let t = 0; t < seconds; t += 0.4) m.step(t, moodOf(mood));
      marks.push({ id: m.piece?.id, length: m.piece?.length });
    } else {
      for (const id of ['sea', 'wind', 'leaves', 'murmur', 'crickets', 'fire', 'rain', 'gale', 'hot', 'rumble', 'cicadas']) if (scene[id]?.level) bank.get(id);
      const a = createAmbience(mixer, { seed });
      for (let t = 0; t < seconds; t += 0.4) a.step(t, scene);
    }
  }
  const buf = await ctx.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1), pcm = new Int16Array(L.length * 2);
  for (let i = 0; i < L.length; i++) {
    pcm[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767;
    pcm[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
  }
  const url = await new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(new Blob([pcm])); });
  return { marks, pcm: url.slice(url.indexOf(',') + 1) };
}

fs.mkdirSync(out, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'warn' });
await server.listen();
const browser = await launchPlacedChrome({ place: 'offscreen', purpose: 'render-audio' });
try {
  const render = async (take) => {
    const page = await browser.newPage(), name = take.split('-')[1];
    await page.goto(`http://127.0.0.1:${port}/src/audio/config.js`); // any small page of this origin
    const got = await page.evaluate(inPage, { take, seed, mood: music[name] ?? {}, scene: ambience[name] ?? null, clip: CLIPS[name] ?? null });
    await page.close();
    const file = path.join(out, `${take}.wav`);
    fs.writeFileSync(file, wavFile(Buffer.from(got.pcm, 'base64'), 48000, 2));
    if (got.marks.length) fs.writeFileSync(path.join(out, `${take}.json`), JSON.stringify(got.marks, null, 1));
    const wav = readWav(file), m = measure(wav);
    fs.writeFileSync(path.join(out, `${take}.png`), spectrogram(wav));
    const what = take.startsWith('music') ? `  ${got.marks[0]?.id}` : '';
    console.log(`${take.padEnd(15)} ${m.seconds.toFixed(0)} s  ${m.lufs.toFixed(1)} LUFS  loudest ${m.loudest.toFixed(1)}  peak ${m.peak.toFixed(1)} dBFS  clipped ${m.clipped}  <200/2k/5k/> ${m.bands.join(' / ')} %${what}`);
    if (m.clipped || !(m.lufs > -60)) process.exitCode = 1;
  };
  for (let i = 0; i < only.length; i += 8) await Promise.all(only.slice(i, i + 8).map(render));
} finally {
  await browser.close();
  await server.close();
}
