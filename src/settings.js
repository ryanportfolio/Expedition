// Player settings, kept in the browser between visits. game.settings is one of these.
//
//   hints    the two advisors speak
//   effects  camera shake and full-screen flashes
//   edgePan  the view moves when the mouse rests on the window's edge
//   volume   0 .. 1, everything
//   music    0 .. 1, the music alone
//   uiSize   -1, 0 or 1: menu size, in steps of one device pixel per interface pixel
//
// Read a value as settings.hints; change it with settings.set('hints', false), which saves it.
// Without localStorage (node, private windows) the values last for the session.

const KEY = 'expedition-settings';
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const VALID = Object.freeze({
  hints: (v) => typeof v === 'boolean',
  effects: (v) => typeof v === 'boolean',
  edgePan: (v) => typeof v === 'boolean',
  music: (v) => Number.isFinite(v) && v >= 0 && v <= 1,
  volume: (v) => Number.isFinite(v) && v >= 0 && v <= 1,
  uiSize: (v) => v === -1 || v === 0 || v === 1,
});

/** `store` is a localStorage-like object, or null to keep nothing. */
export function createSettings(store = null) {
  const settings = {
    hints: true,
    effects: !reducedMotion(),
    edgePan: true,
    volume: 0.7,
    music: 0.6,
    uiSize: 0,
    /** Changes one value and saves; an unknown name or a bad value is ignored. Returns whether it took. */
    set(name, value) {
      if (!Object.hasOwn(VALID, name) || !VALID[name](value)) return false;
      settings[name] = value;
      const out = {};
      for (const k of Object.keys(VALID)) out[k] = settings[k];
      try { store?.setItem(KEY, JSON.stringify(out)); } catch { /* storage full or blocked: the value still holds for this visit */ }
      return true;
    },
  };
  try {
    const saved = JSON.parse(store?.getItem(KEY) ?? 'null');
    if (saved && typeof saved === 'object') for (const k of Object.keys(VALID)) if (VALID[k](saved[k])) settings[k] = saved[k];
  } catch { /* unreadable: keep the defaults */ }
  return settings;
}
