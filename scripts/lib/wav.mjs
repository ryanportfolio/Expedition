// WAV files for the audio tools: write, read, measure (loudness, peaks, clipping, bands) and draw a
// spectrogram. Node only, no dependencies.
import fs from 'node:fs';
import { encodePNG } from './png.mjs';

/** 16-bit PCM file from interleaved Int16 bytes. */
export function wavFile(pcm, rate, channels) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8, 'latin1'); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34); h.write('data', 36, 'latin1'); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
/** { rate, chans: [Float32Array] } of a file written by wavFile. */
export function readWav(file) {
  const b = fs.readFileSync(file), channels = b.readUInt16LE(22), rate = b.readUInt32LE(24), n = Math.floor((b.length - 44) / 2 / channels);
  const chans = Array.from({ length: channels }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < channels; c++) chans[c][i] = b.readInt16LE(44 + (i * channels + c) * 2) / 32768;
  return { rate, chans };
}

function biquad(x, [b0, b1, b2, a1, a2]) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
const db = (v) => 10 * Math.log10(Math.max(v, 1e-12));

/**
 * { seconds, lufs (gated, BS.1770, 48 kHz only), loudest (400 ms, LUFS), peak (dBFS), clipped (samples at full scale), bands }.
 * bands: % of the energy under 200 Hz, 200-2000, 2000-5000, over 5000.
 */
export function measure({ rate, chans }) {
  if (rate !== 48000) throw new Error(`measure: expected 48000 Hz, got ${rate}`);
  const K = chans.map((c) => biquad(biquad(c, [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585]), [1, -2, 1, -1.99004745483398, 0.99007225036621]));
  const win = rate * 0.4, hop = rate * 0.1, blocks = [];
  for (let s = 0; s + win <= chans[0].length; s += hop) {
    let e = 0;
    for (const k of K) for (let i = s; i < s + win; i++) e += k[i] * k[i];
    blocks.push(e / win);
  }
  const L = (e) => -0.691 + db(e), mean = (a) => a.reduce((p, v) => p + v, 0) / Math.max(1, a.length);
  const heard = blocks.filter((e) => L(e) > -70), gate = L(mean(heard)) - 10;
  let peak = 0, clipped = 0;
  for (const c of chans) for (const v of c) { const a = Math.abs(v); peak = Math.max(peak, a); if (a >= 0.9999) clipped++; }
  const { mags, bins, frames } = stft({ chans }, 2048, 4096), bands = [0, 0, 0, 0];
  for (let f = 0; f < frames; f++) for (let b = 1; b < bins; b++) {
    const h = (b * rate) / 2048;
    bands[h < 200 ? 0 : h < 2000 ? 1 : h < 5000 ? 2 : 3] += mags[f * bins + b] ** 2;
  }
  const all = bands.reduce((a, v) => a + v, 0) || 1;
  return {
    seconds: chans[0].length / rate, lufs: L(mean(heard.filter((e) => L(e) > gate))), loudest: L(Math.max(...blocks, 1e-12)),
    peak: 2 * db(peak), clipped, bands: bands.map((v) => Math.round((v / all) * 1000) / 10),
  };
}

function stft({ chans }, N, hop) {
  const n = chans[0].length, frames = Math.max(1, Math.floor((n - N) / hop) + 1), bins = N / 2, mags = new Float32Array(frames * bins);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) {
      let v = 0;
      for (const c of chans) v += c[f * hop + i] || 0;
      re[i] = (v / chans.length) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      im[i] = 0;
    }
    for (let i = 1, j = 0; i < N; i++) {
      let b = N >> 1;
      for (; j & b; b >>= 1) j ^= b;
      j ^= b;
      if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
    }
    for (let len = 2; len <= N; len <<= 1) {
      const a = (-2 * Math.PI) / len, half = len >> 1;
      for (let k = 0; k < half; k++) {
        const wr = Math.cos(a * k), wi = Math.sin(a * k);
        for (let i = k; i < N; i += len) {
          const j = i + half, tr = re[j] * wr - im[j] * wi, ti = re[j] * wi + im[j] * wr;
          re[j] = re[i] - tr; im[j] = im[i] - ti; re[i] += tr; im[i] += ti;
        }
      }
    }
    for (let b = 0; b < bins; b++) mags[f * bins + b] = (Math.hypot(re[b], im[b]) * 4) / N;
  }
  return { mags, bins, frames };
}

/** Spectrogram as PNG bytes: time across, 50 Hz to 16 kHz up on a log scale, -90 to -20 dB dark to bright, a waveform below. */
export function spectrogram(wav, width = 1600, height = 480) {
  const N = 4096, n = wav.chans[0].length, hop = Math.max(64, Math.floor((n - N) / width)), { mags, bins, frames } = stft(wav, N, hop);
  const H = height + 120, px = new Uint8Array(width * H * 4);
  for (let x = 0; x < width; x++) {
    const f = Math.min(frames - 1, Math.floor((x / width) * frames));
    for (let y = 0; y < height; y++) {
      const hz = 50 * (16000 / 50) ** (1 - y / height), b = Math.min(bins - 1, Math.max(1, Math.round((hz * N) / wav.rate)));
      const v = Math.min(1, Math.max(0, (20 * Math.log10(mags[f * bins + b] + 1e-9) + 90) / 70));
      px.set([255 * Math.min(1, v * 1.9), 255 * Math.max(0, v * 1.6 - 0.45), 255 * (v < 0.4 ? v * 1.3 : Math.max(0, 0.68 - v * 0.6)), 255], (y * width + x) * 4);
    }
    let top = 0;
    for (let i = Math.floor((x / width) * n); i < Math.floor(((x + 1) / width) * n); i++) top = Math.max(top, Math.abs(wav.chans[0][i]));
    for (let y = 0; y < 120; y++) px.set(Math.abs(y - 60) <= top * 58 ? [230, 190, 110, 255] : [24, 26, 34, 255], ((height + y) * width + x) * 4);
  }
  for (const hz of [100, 1000, 10000]) {
    const y = Math.round(height * (1 - Math.log(hz / 50) / Math.log(320)));
    for (let x = 0; x < width; x += 6) px.set([200, 200, 200, 255], (y * width + x) * 4);
  }
  return encodePNG(width, H, px, { rgb: true });
}
